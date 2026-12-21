package com.smartrecruit.application.repository;

import com.smartrecruit.application.model.CompanyReview;
import com.smartrecruit.application.model.ReviewStatus;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;

import java.util.List;
import java.util.UUID;

/** Company reviews of candidates (BE-COMP-06). */
public interface CompanyReviewRepository extends JpaRepository<CompanyReview, UUID> {

    boolean existsByApplicationId(UUID applicationId);

    List<CompanyReview> findByCandidateIdOrderByCreatedAtDesc(UUID candidateId);

    List<CompanyReview> findByCompanyIdAndStatus(UUID companyId, ReviewStatus status);

    Page<CompanyReview> findByCompanyIdAndStatusOrderByCreatedAtDescIdAsc(UUID companyId, ReviewStatus status, Pageable page);

    /** Oldest first: the moderation queue. */
    Page<CompanyReview> findByStatusOrderByCreatedAtAscIdAsc(ReviewStatus status, Pageable page);

    Page<CompanyReview> findByReportedAtNotNullOrderByReportedAtAscIdAsc(Pageable page);

    /** Right to be forgotten: the free text may identify the candidate. */
    @Modifying
    @Query("delete from CompanyReview r where r.candidateId = :candidateId")
    int deleteByCandidateId(UUID candidateId);
}
