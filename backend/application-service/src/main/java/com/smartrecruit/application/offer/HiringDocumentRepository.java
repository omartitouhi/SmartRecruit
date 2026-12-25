package com.smartrecruit.application.offer;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;

import java.util.UUID;

public interface HiringDocumentRepository extends JpaRepository<HiringDocument, UUID> {

    long countByCandidateId(UUID candidateId);

    @Modifying
    @Query("delete from HiringDocument d where d.candidateId = :candidateId")
    int deleteByCandidateId(UUID candidateId);
}
