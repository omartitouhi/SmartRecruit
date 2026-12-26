package com.smartrecruit.application.reference;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;

import java.util.List;
import java.util.UUID;

public interface ReferenceRequestRepository extends JpaRepository<ReferenceRequest, UUID> {

    List<ReferenceRequest> findByCandidateIdOrderByRequestedAtDesc(UUID candidateId);

    @Modifying
    @Query("delete from ReferenceRequest r where r.candidateId = :candidateId")
    int deleteByCandidateId(UUID candidateId);
}
