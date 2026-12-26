package com.smartrecruit.user.campaign;

import org.springframework.data.jpa.repository.JpaRepository;

import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface TalentCampaignRepository extends JpaRepository<TalentCampaign, UUID> {

    List<TalentCampaign> findTop100ByCompanyIdOrderBySentAtDesc(UUID companyId);

    List<TalentCampaign> findByCompanyIdAndSentAtAfter(UUID companyId, Instant since);

    Optional<TalentCampaign> findByIdAndCompanyId(UUID id, UUID companyId);
}
