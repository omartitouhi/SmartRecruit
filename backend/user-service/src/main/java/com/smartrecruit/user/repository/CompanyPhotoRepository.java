package com.smartrecruit.user.repository;

import com.smartrecruit.user.model.CompanyPhoto;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.Optional;
import java.util.UUID;

public interface CompanyPhotoRepository extends JpaRepository<CompanyPhoto, UUID> {

    Optional<CompanyPhoto> findByIdAndCompanyId(UUID id, UUID companyId);
}
