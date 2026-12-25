package com.smartrecruit.application.offer;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;

import java.util.List;
import java.util.UUID;

public interface OfferLetterRepository extends JpaRepository<OfferLetter, UUID> {

    List<OfferLetter> findByCompanyIdOrderByUpdatedAtDesc(UUID companyId);

    List<OfferLetter> findByApplicationIdOrderByCreatedAtDesc(UUID applicationId);

    List<OfferLetter> findByCandidateIdOrderByCreatedAtDesc(UUID candidateId);

    @Modifying
    @Query("delete from OfferLetter l where l.candidateId = :candidateId")
    int deleteByCandidateId(UUID candidateId);
}
