package com.smartrecruit.user.campaign;

import org.springframework.data.jpa.repository.JpaRepository;

import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface CampaignRecipientRepository extends JpaRepository<CampaignRecipient, UUID> {

    List<CampaignRecipient> findByCampaignIdIn(Collection<UUID> campaignIds);

    List<CampaignRecipient> findByCandidateId(UUID candidateId);

    Optional<CampaignRecipient> findByIdAndCandidateId(UUID id, UUID candidateId);

    void deleteByCandidateId(UUID candidateId);
}
