package com.smartrecruit.dashboard.repository;

import com.smartrecruit.dashboard.model.SupportRequest;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.UUID;

public interface SupportRequestRepository extends JpaRepository<SupportRequest, UUID> {

    List<SupportRequest> findByAuthorIdOrderByCreatedAtDesc(UUID authorId);

    Page<SupportRequest> findByStatus(String status, Pageable pageable);

    long countByAuthorIdAndStatusNot(UUID authorId, String status);

    void deleteByAuthorId(UUID authorId);
}
