package com.smartrecruit.application.offer;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;

import java.util.Collection;
import java.util.List;
import java.util.UUID;

public interface OnboardingItemRepository extends JpaRepository<OnboardingItem, UUID> {

    List<OnboardingItem> findByOnboardingIdInOrderByDueOnAscTitleAsc(Collection<UUID> onboardingIds);

    long countByOnboardingId(UUID onboardingId);

    /** To call before the onboardings of the candidate are deleted. */
    @Modifying
    @Query("delete from OnboardingItem i where i.onboardingId in (select o.id from Onboarding o where o.candidateId = :candidateId)")
    int deleteByCandidateId(UUID candidateId);
}
