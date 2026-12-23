package com.smartrecruit.application.repository;

import com.smartrecruit.application.model.Referral;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface ReferralRepository extends JpaRepository<Referral, UUID> {

    boolean existsByJobId(UUID jobId);

    Optional<Referral> findByJobIdAndEmail(UUID jobId, String email);

    List<Referral> findByJobIdOrderByCreatedAtDesc(UUID jobId);

    /** Right to be forgotten: the email of a candidate who applied. */
    void deleteByApplicationIdIn(Collection<UUID> applicationIds);
}
