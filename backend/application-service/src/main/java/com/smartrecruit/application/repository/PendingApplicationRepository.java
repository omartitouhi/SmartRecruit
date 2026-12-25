package com.smartrecruit.application.repository;

import com.smartrecruit.application.model.PendingApplication;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

/** BE-APP-11. */
public interface PendingApplicationRepository extends JpaRepository<PendingApplication, UUID> {

    List<PendingApplication> findByCandidateIdOrderByCreatedAtDesc(UUID candidateId);

    Optional<PendingApplication> findByCandidateIdAndJobId(UUID candidateId, UUID jobId);

    /** @return 1 for the only caller that may send it, 0 for the others */
    @Transactional
    @Modifying(flushAutomatically = true, clearAutomatically = true) // else saving it again would see no change
    @Query("delete from PendingApplication p where p.id = :id")
    int claim(UUID id);

    /** Right to be forgotten. */
    @Transactional
    @Modifying
    @Query("delete from PendingApplication p where p.candidateId = :candidateId")
    int deleteByCandidateId(UUID candidateId);
}
