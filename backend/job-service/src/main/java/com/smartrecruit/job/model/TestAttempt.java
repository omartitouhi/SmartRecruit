package com.smartrecruit.job.model;

import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import jakarta.persistence.UniqueConstraint;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.time.Instant;
import java.util.UUID;

/** The single attempt of a candidate at the test of an offer (BE-JOB-11). */
@Entity
@Table(name = "test_attempts", uniqueConstraints = @UniqueConstraint(name = "uk_test_attempt", columnNames = {"jobId", "candidateId"}))
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class TestAttempt {

    @Id
    private UUID id;

    private UUID jobId;

    private UUID candidateId;

    private Instant startedAt;

    /** Set at the start: answers are refused afterwards. */
    private Instant expiresAt;

    private Instant submittedAt;

    /** In percent, null until submitted. */
    private Integer score;
}
