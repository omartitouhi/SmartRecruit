package com.smartrecruit.application.reference;

import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface JobReferenceRepository extends JpaRepository<JobReference, UUID> {

    List<JobReference> findByApplicationIdOrderBySentAtAsc(UUID applicationId);

    List<JobReference> findByCandidateIdOrderBySentAtAsc(UUID candidateId);

    Optional<JobReference> findByTokenHash(String tokenHash);

    /** An answer sent twice at the same time is kept once. */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select r from JobReference r where r.tokenHash = :tokenHash")
    Optional<JobReference> lockByTokenHash(String tokenHash);

    @Modifying
    @Query("delete from JobReference r where r.candidateId = :candidateId")
    int deleteByCandidateId(UUID candidateId);
}
