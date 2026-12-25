package com.smartrecruit.application.offer;

import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface OfferTemplateRepository extends JpaRepository<OfferTemplate, UUID> {

    List<OfferTemplate> findByCompanyIdOrderByNameAsc(UUID companyId);

    Optional<OfferTemplate> findByIdAndCompanyId(UUID id, UUID companyId);

    long countByCompanyId(UUID companyId);
}
