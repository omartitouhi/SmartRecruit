package com.smartrecruit.user.repository;

import com.smartrecruit.user.model.Portfolio;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.Optional;
import java.util.UUID;

public interface PortfolioRepository extends JpaRepository<Portfolio, UUID> {

    Optional<Portfolio> findBySlug(String slug);

    Optional<Portfolio> findBySlugAndPublishedTrue(String slug);
}
