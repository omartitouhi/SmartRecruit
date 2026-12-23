package com.smartrecruit.job.repository;

import com.smartrecruit.job.model.JobInvitation;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.UUID;

public interface JobInvitationRepository extends JpaRepository<JobInvitation, UUID> {

    List<JobInvitation> findByJobId(UUID jobId);

    List<JobInvitation> findByCandidateIdOrderByInvitedAtDesc(UUID candidateId);

    boolean existsByJobIdAndCandidateId(UUID jobId, UUID candidateId);

    void deleteByCandidateId(UUID candidateId);
}
