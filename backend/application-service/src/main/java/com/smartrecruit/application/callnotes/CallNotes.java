package com.smartrecruit.application.callnotes;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Id;
import jakarta.persistence.Index;
import jakarta.persistence.Table;
import jakarta.persistence.UniqueConstraint;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

/** Notes of the AI on one round of live interview (BE-NOTES-01): what the candidate agreed to, and the draft made from what was said. */
@Entity
@Table(name = "call_notes", uniqueConstraints = @UniqueConstraint(name = "uk_call_notes_round", columnNames = {"applicationId", "round"}),
        indexes = {@Index(name = "ix_call_notes_candidate", columnList = "candidateId"),
                @Index(name = "ix_call_notes_delete_after", columnList = "deleteAfter")})
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class CallNotes {

    public enum Status {
        /** The company asked, the candidate has not answered. */
        REQUESTED,
        /** What is said in the room is transcribed. */
        AGREED,
        /** Refused, or stopped by the candidate: only they can change their mind. What was already noted stays until they erase it. */
        REFUSED,
        /** Stopped by the company, which may ask again. */
        STOPPED,
        /** The candidate took back their agreement: nothing is left, and the company cannot ask again. */
        ERASED
    }

    /** @param passage the one it is copied from, word for word */
    public record Quote(String text, UUID passage) {
    }

    /** @param summary null when nothing reliable could be written: the quote is enough */
    public record Point(String question, String summary, Quote quote) {
    }

    /** @param evidence empty when the criterion does not seem to have been discussed */
    public record CriterionEvidence(String key, String label, List<Quote> evidence) {
    }

    /**
     * Never a score nor a recommendation.
     *
     * @param asked    questions of the candidate
     * @param leftOut  sentences about private life, kept out of the draft
     * @param engine   {@code rules}, or the name of the local model
     * @param passages how many the draft was made from
     */
    public record Draft(List<Point> points, List<CriterionEvidence> criteria, List<Quote> asked, int leftOut, String engine,
                        Instant preparedAt, int passages) {
    }

    @Id
    private UUID id;

    @Column(nullable = false)
    private UUID applicationId;

    /** Round of interviews it is about, from 1 (BE-PIPE-03). */
    @Column(nullable = false)
    private int round;

    @Column(nullable = false)
    private UUID jobId;

    @Column(nullable = false)
    private UUID companyId;

    @Column(nullable = false)
    private UUID candidateId;

    @Column(length = 200)
    private String jobTitle;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 20)
    private Status status;

    /** Told when the draft is ready. */
    @Column(nullable = false)
    private UUID requestedBy;

    @Column(nullable = false)
    private Instant requestedAt;

    /** Null until the candidate agrees. */
    private Instant agreedAt;

    /** Closing time of the room: the draft is then prepared without waiting for someone to ask. */
    @Column(nullable = false)
    private Instant closesAt;

    private Instant lastPassageAt;

    @Column(nullable = false)
    private boolean draftPending;

    private Instant draftRequestedAt;

    @JdbcTypeCode(SqlTypes.JSON)
    private Draft draft;

    @Column(nullable = false)
    private Instant deleteAfter;
}
