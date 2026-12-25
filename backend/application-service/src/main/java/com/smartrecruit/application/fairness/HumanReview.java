package com.smartrecruit.application.fairness;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Id;
import jakarta.persistence.Index;
import jakarta.persistence.Table;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.time.Instant;
import java.util.UUID;

/** A candidate asks that a person looks again at their score or at a refusal (BE-FAIR-03). */
@Entity
@Table(name = "human_reviews", indexes = {@Index(name = "ix_human_reviews_company", columnList = "companyId"),
        @Index(name = "ix_human_reviews_application", columnList = "applicationId"),
        @Index(name = "ix_human_reviews_candidate", columnList = "candidateId")})
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class HumanReview {

    public enum Outcome {
        /** Read again by a person: nothing changes. */
        CONFIRMED,
        /** The score does not reflect the application: the team no longer relies on it. */
        SCORE_SET_ASIDE,
        /** The refusal is cancelled, the application is studied again. */
        REOPENED
    }

    @Id
    private UUID id;

    @Column(nullable = false)
    private UUID applicationId;

    @Column(nullable = false)
    private UUID jobId;

    @Column(nullable = false)
    private UUID companyId;

    @Column(nullable = false)
    private UUID candidateId;

    /** What the candidate wants looked at, optional. */
    @Column(length = 1000)
    private String reason;

    @Column(nullable = false)
    private Instant requestedAt;

    /** Null while the request waits. */
    private Instant answeredAt;

    private UUID answeredBy;

    @Enumerated(EnumType.STRING)
    @Column(length = 20)
    private Outcome outcome;

    /** Explanation read by the candidate, always given with an answer. */
    @Column(length = 2000)
    private String message;

    public boolean answered() {
        return answeredAt != null;
    }
}
