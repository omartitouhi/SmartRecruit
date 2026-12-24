package com.smartrecruit.job.repository;

import com.smartrecruit.job.model.TechnicalTest;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.UUID;

public interface TechnicalTestRepository extends JpaRepository<TechnicalTest, UUID> {
}
