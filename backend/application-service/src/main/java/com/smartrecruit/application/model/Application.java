package com.smartrecruit.application.model;

import com.smartrecruit.application.dto.MatchScoreDto;
import jakarta.persistence.CollectionTable;
import jakarta.persistence.Column;
import jakarta.persistence.ElementCollection;
import jakarta.persistence.Embedded;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.FetchType;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.OrderColumn;
import jakarta.persistence.Table;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;
import org.hibernate.annotations.DynamicUpdate;
import org.hibernate.annotations.Fetch;
import org.hibernate.annotations.FetchMode;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

import java.time.Instant;
import java.util.ArrayList;
import java.util.EnumSet;
import java.util.List;
import java.util.Set;
import java.util.UUID;

/**
 * Field-for-field match of the {@code Application} entity in {@code DATA_MODEL.md} (§3.4).
 * {@code jobId} and {@code candidateId} are logical FKs toward job-service and
 * user-service respectively.
 *
 * {@code matchScore} is stored as the raw JSON body returned by
 * {@code POST /api/v1/ai/matching/score} (see {@link MatchScoreDto}) in a JSON column;
 * it stays null until the AI score is computed (BE-MATCH-01).
 *
 * <p>Only the changed columns are written: the score arrives in the background and must not undo a status set by a
 * recruiter at the same moment, nor the reverse.
 */
@Entity
@DynamicUpdate
@Table(name = "applications")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class Application {

    @Id
    private UUID id;

    private UUID jobId;

    private UUID candidateId;

    /** Company owning the job, copied at application time so recruiter checks need no job lookup. */
    private UUID companyId;

    @Enumerated(EnumType.STRING)
    private ApplicationStatus status;

    @JdbcTypeCode(SqlTypes.JSON)
    private MatchScoreDto matchScore;

    private Instant appliedAt;

    /**
     * Optional cover letter (EXT-APP-01). A plain varchar rather than a {@code @Lob}: PostgreSQL maps a
     * Hibernate LOB to {@code oid}. 5000 is the API limit.
     */
    @Column(length = 5000)
    private String coverLetter;

    /**
     * Anonymous hiring (BE-APP-09), copied from the offer at application time: a candidate who applied under this
     * promise keeps it even if the offer changes. Null on rows created before the mode.
     */
    private Boolean anonymous;

    /** Answers to the screening questions of the offer (BE-JOB-09); null when it had none. */
    @JdbcTypeCode(SqlTypes.JSON)
    private List<ScreeningAnswer> screeningAnswers;

    /** BE-JOB-09: an eliminatory question was not answered as expected; only the hiring team knows. */
    private Boolean outOfCriteria;

    /** Recruiter who referred the candidate (BE-APP-10), null otherwise. */
    private UUID referredBy;

    /** BE-DASH-06. */
    @Enumerated(EnumType.STRING)
    @Column(length = 20)
    private ApplicationSource source;

    /** Interview planned while the application is in INTERVIEW (EXT-APP-02); null when none. */
    @Embedded
    private Interview interview;

    /** Stage of the pipeline (BE-PIPE-02); null for the first one of the status, see {@link Pipeline#stageOf}. */
    private UUID stageId;

    /** Round of {@link #interview}, from 1 (BE-PIPE-03); null on rows created before the rounds. */
    private Integer interviewRound;

    @JdbcTypeCode(SqlTypes.JSON)
    private List<PastInterview> pastInterviews;

    @ElementCollection(fetch = FetchType.EAGER)
    @Fetch(FetchMode.SUBSELECT)
    @OrderColumn(name = "position")
    @CollectionTable(name = "application_status_history", joinColumns = @JoinColumn(name = "application_id"))
    @Builder.Default
    private List<StatusHistoryEntry> statusHistory = new ArrayList<>();

    /**
     * BE-APP-09: the hiring team learns who the candidate is from the INTERVIEW stage on. A candidate rejected before it
     * stays anonymous.
     */
    public boolean identityHidden() {
        return Boolean.TRUE.equals(anonymous) && !IDENTITY_KNOWN.contains(status)
                && !(status == ApplicationStatus.REJECTED && statusHistory.stream()
                .anyMatch(entry -> entry.getStatus() == ApplicationStatus.INTERVIEW));
    }

    /** Statuses that say by themselves that the candidate reached the interviews. */
    public static final Set<ApplicationStatus> IDENTITY_KNOWN = EnumSet.of(ApplicationStatus.INTERVIEW, ApplicationStatus.ACCEPTED);

    public int round() {
        return interviewRound == null ? 1 : interviewRound;
    }

    public List<PastInterview> earlierInterviews() {
        return pastInterviews == null ? List.of() : pastInterviews;
    }

    /**
     * What the candidate may read of the history: the stages are internal, so a move between two of them only appears when
     * it came with a message, and never with the name of the stage.
     */
    public List<StatusHistoryEntry> candidateHistory() {
        List<StatusHistoryEntry> visible = new ArrayList<>();
        ApplicationStatus previous = null;
        for (StatusHistoryEntry entry : statusHistory) {
            if (entry.getStatus() != previous || entry.getMessage() != null) {
                visible.add(new StatusHistoryEntry(entry.getStatus(), entry.getChangedAt(), entry.getChangedBy(),
                        entry.getMessage(), entry.getRejectionReason(), entry.getMissingSkills(), null));
            }
            previous = entry.getStatus();
        }
        return visible;
    }
}
