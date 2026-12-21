package com.smartrecruit.application.model;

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
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

import java.time.Instant;
import java.util.Map;
import java.util.UUID;

/**
 * Review of a company by a candidate whose application was accepted or rejected (BE-COMP-06): one per
 * application. Shown without its author; {@code candidateId} only serves the author and the right to be forgotten.
 */
@Entity
@Table(name = "company_reviews", indexes = @Index(name = "ix_company_reviews_company", columnList = "companyId, status"))
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class CompanyReview {

    @Id
    private UUID id;

    @Column(nullable = false, unique = true)
    private UUID applicationId;

    @Column(nullable = false)
    private UUID companyId;

    @Column(nullable = false)
    private UUID candidateId;

    /** Rating 1..5 per {@link ReviewCriterion} name, every criterion present. */
    @JdbcTypeCode(SqlTypes.JSON)
    @Column(nullable = false)
    private Map<String, Integer> ratings;

    @Column(length = 2000, nullable = false)
    private String comment;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 20)
    private ReviewStatus status;

    @Column(nullable = false)
    private Instant createdAt;

    /** Set while a report waits for an admin, cleared by the next moderation. */
    private Instant reportedAt;

    @Column(length = 500)
    private String reportReason;

    private Instant moderatedAt;

    /** Why the review was hidden, told to its author. */
    @Column(length = 500)
    private String moderationReason;
}
