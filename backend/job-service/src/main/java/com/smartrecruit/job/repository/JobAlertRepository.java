package com.smartrecruit.job.repository;

import com.smartrecruit.job.model.JobAlert;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

/** Saved searches of the candidates (BE-JOB-07). */
public interface JobAlertRepository extends JpaRepository<JobAlert, UUID> {

    List<JobAlert> findByCandidateIdOrderByCreatedAtDesc(UUID candidateId);

    long countByCandidateId(UUID candidateId);

    Optional<JobAlert> findByIdAndCandidateId(UUID id, UUID candidateId);

    void deleteByCandidateId(UUID candidateId);
}
