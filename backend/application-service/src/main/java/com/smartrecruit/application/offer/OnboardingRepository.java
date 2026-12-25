package com.smartrecruit.application.offer;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;

import java.util.List;
import java.util.UUID;

public interface OnboardingRepository extends JpaRepository<Onboarding, UUID> {

    List<Onboarding> findByCompanyIdOrderByStartDateDesc(UUID companyId);

    List<Onboarding> findByCandidateIdOrderByStartDateDesc(UUID candidateId);

    @Modifying
    @Query("delete from Onboarding o where o.candidateId = :candidateId")
    int deleteByCandidateId(UUID candidateId);
}
