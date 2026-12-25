package com.smartrecruit.job.repository;

import com.smartrecruit.job.model.TestAttempt;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;

import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface TestAttemptRepository extends JpaRepository<TestAttempt, UUID> {

    boolean existsByJobId(UUID jobId);

    Optional<TestAttempt> findByJobIdAndCandidateId(UUID jobId, UUID candidateId);

    List<TestAttempt> findByJobId(UUID jobId);

    List<TestAttempt> findByCandidateId(UUID candidateId);

    /** Handed in before {@code before} and still not graded: code-runner was unavailable, or this service restarted. */
    List<TestAttempt> findByGradingTrueAndSubmittedAtBefore(Instant before);

    /** @return 1 for the caller that finishes the grading, 0 when another one already did */
    @Modifying
    @Query("update TestAttempt a set a.grading = false where a.id = :id and a.grading = true")
    int finishGrading(UUID id);

    void deleteByCandidateId(UUID candidateId);
}
