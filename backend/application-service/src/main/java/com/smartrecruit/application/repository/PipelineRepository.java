package com.smartrecruit.application.repository;

import com.smartrecruit.application.model.Pipeline;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.UUID;

public interface PipelineRepository extends JpaRepository<Pipeline, UUID> {

    /** Offers of a company that have their own pipeline. */
    List<Pipeline> findByCompanyIdAndJobIdNotNull(UUID companyId);
}
