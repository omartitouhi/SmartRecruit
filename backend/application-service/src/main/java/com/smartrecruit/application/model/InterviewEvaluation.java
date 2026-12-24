package com.smartrecruit.application.model;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Id;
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
import java.util.Map;
import java.util.UUID;

/**
 * Interview evaluation of one recruiter for one application (BE-INT-03): one per recruiter and per
 * round (BE-PIPE-03), replaced on each save.
 * Internal to the hiring team, never exposed to the candidate (nor in their personal data export).
 */
@Entity
@Table(name = "interview_evaluations",
        uniqueConstraints = @UniqueConstraint(name = "uk_interview_evaluations_author",
                columnNames = {"applicationId", "authorId", "round"}))
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class InterviewEvaluation {

    @Id
    private UUID id;

    @Column(nullable = false)
    private UUID applicationId;

    /** accountId of the recruiter who evaluated. */
    @Column(nullable = false)
    private UUID authorId;

    /** Round of interviews it is about, from 1. */
    @Column(nullable = false)
    private int round;

    /** Score 1..5 per criterion: {@link InterviewCriterion} names, or the labels chosen for the stage. */
    @JdbcTypeCode(SqlTypes.JSON)
    @Column(nullable = false)
    private Map<String, Integer> scores;

    @Column(length = 2000, nullable = false)
    private String opinion;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false)
    private EvaluationRecommendation recommendation;

    private Instant createdAt;

    private Instant updatedAt;
}
