package com.smartrecruit.application.webhook;

import org.springframework.data.jpa.repository.JpaRepository;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

public interface WebhookDeliveryRepository extends JpaRepository<WebhookDelivery, UUID> {

    List<WebhookDelivery> findTop50ByNextAttemptAtLessThanEqualOrderByNextAttemptAtAsc(Instant now);

    List<WebhookDelivery> findTop20ByCompanyIdOrderByCreatedAtDesc(UUID companyId);

    void deleteByCompanyId(UUID companyId);

    void deleteByCreatedAtBefore(Instant limit);
}
