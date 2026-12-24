package com.smartrecruit.application.repository;

import com.smartrecruit.application.model.MessageTemplate;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

/** Message templates of the companies (BE-COMP-04). */
public interface MessageTemplateRepository extends JpaRepository<MessageTemplate, UUID> {

    List<MessageTemplate> findByCompanyIdOrderByNameAsc(UUID companyId);

    Optional<MessageTemplate> findByIdAndCompanyId(UUID id, UUID companyId);

    long countByCompanyId(UUID companyId);
}
