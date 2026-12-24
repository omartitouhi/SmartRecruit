package com.smartrecruit.job.repository;

import com.smartrecruit.job.model.JobTemplate;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface JobTemplateRepository extends JpaRepository<JobTemplate, UUID> {

    List<JobTemplate> findByCompanyIdOrderByNameAsc(UUID companyId);

    long countByCompanyId(UUID companyId);

    Optional<JobTemplate> findByIdAndCompanyId(UUID id, UUID companyId);
}
