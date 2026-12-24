package com.smartrecruit.job.repository;

import com.smartrecruit.job.model.TestAttempt;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface TestAttemptRepository extends JpaRepository<TestAttempt, UUID> {

    boolean existsByJobId(UUID jobId);

    Optional<TestAttempt> findByJobIdAndCandidateId(UUID jobId, UUID candidateId);

    List<TestAttempt> findByJobId(UUID jobId);

    List<TestAttempt> findByCandidateId(UUID candidateId);

    void deleteByCandidateId(UUID candidateId);
}
