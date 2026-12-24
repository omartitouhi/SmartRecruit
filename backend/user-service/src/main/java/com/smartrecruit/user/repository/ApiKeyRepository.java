package com.smartrecruit.user.repository;

import com.smartrecruit.user.model.ApiKey;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface ApiKeyRepository extends JpaRepository<ApiKey, UUID> {

    List<ApiKey> findByCompanyIdAndRevokedAtIsNullOrderByCreatedAtDesc(UUID companyId);

    long countByCompanyIdAndRevokedAtIsNull(UUID companyId);

    Optional<ApiKey> findByIdAndCompanyIdAndRevokedAtIsNull(UUID id, UUID companyId);

    Optional<ApiKey> findByKeyHashAndRevokedAtIsNull(String keyHash);
}
