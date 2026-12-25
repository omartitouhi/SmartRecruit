package com.smartrecruit.application.dto;

import com.smartrecruit.application.model.Application;
import com.smartrecruit.application.model.ApplicationStatus;
import com.smartrecruit.application.model.Interview;
import com.smartrecruit.application.model.PastInterview;
import com.smartrecruit.application.model.ScreeningAnswer;
import com.smartrecruit.application.model.StatusHistoryEntry;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

/**
 * {@code Application} of {@code DATA_MODEL.md} §3.4, with the cover letter, history messages and interview
 * (EXT-APP-01/02). {@code notesCount} and {@code averageRating} (EXT-APP-03) are only filled in the views of the
 * hiring team; they stay null in what the candidate receives.
 */
@Getter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class ApplicationResponse {

    private UUID id;
    private UUID jobId;
    private UUID candidateId;
    private ApplicationStatus status;
    private MatchScoreDto matchScore;
    private Instant appliedAt;
    private List<StatusHistoryEntry> statusHistory;
    private String coverLetter;
    private Interview interview;
    /** BE-PIPE-02, hiring team only: null for the first stage of the status. */
    private UUID stageId;
    /** BE-PIPE-03: round of {@code interview}, and those before it. */
    private int interviewRound;
    private List<PastInterview> pastInterviews;
    private Long notesCount;
    private Double averageRating;
    /** BE-APP-09: true while the identity of the candidate is hidden from the hiring team (cover letter included). */
    private boolean anonymous;
    /** BE-JOB-09: {@code matches} is only filled for the hiring team. */
    private List<ScreeningAnswer> screeningAnswers;
    /** BE-JOB-09, hiring team only; null for the candidate. */
    private Boolean outOfCriteria;
    /** BE-APP-10: recruiter who referred the candidate, hiring team only; null while the identity is hidden. */
    private UUID referredBy;

    /** Candidate view: no team notes. */
    public static ApplicationResponse from(Application application) {
        return base(application)
                .statusHistory(application.candidateHistory())
                .pastInterviews(application.earlierInterviews().stream().map(past -> new PastInterview(past.round(), null,
                        past.scheduledAt(), past.durationMinutes(), past.mode(), past.type())).toList())
                .screeningAnswers(application.getScreeningAnswers() == null ? null
                        : application.getScreeningAnswers().stream().map(ScreeningAnswer::withoutVerdict).toList())
                .build();
    }

    /** Hiring team view (recruiters of the company, admins): with the notes summary. */
    public static ApplicationResponse forTeam(Application application, NoteSummary notes) {
        ApplicationResponseBuilder response = base(application).notesCount(notes.count()).averageRating(notes.averageRating())
                .stageId(application.getStageId())
                .screeningAnswers(application.getScreeningAnswers())
                .outOfCriteria(Boolean.TRUE.equals(application.getOutOfCriteria()))
                .referredBy(application.getReferredBy());
        if (application.identityHidden()) {
            // A cover letter is usually signed, and the referrer knows whom they recommended.
            response.anonymous(true).coverLetter(null).referredBy(null);
        }
        return response.build();
    }

    private static ApplicationResponseBuilder base(Application application) {
        return ApplicationResponse.builder()
                .id(application.getId())
                .jobId(application.getJobId())
                .candidateId(application.getCandidateId())
                .status(application.getStatus())
                .matchScore(application.getMatchScore())
                .appliedAt(application.getAppliedAt())
                .statusHistory(application.getStatusHistory())
                .coverLetter(application.getCoverLetter())
                .interview(application.getInterview())
                .interviewRound(application.round())
                .pastInterviews(application.earlierInterviews());
    }
}
