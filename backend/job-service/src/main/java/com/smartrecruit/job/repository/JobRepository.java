package com.smartrecruit.job.repository;

import com.smartrecruit.job.model.Job;
import com.smartrecruit.job.model.JobStatus;
import org.springframework.data.domain.Limit;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.time.LocalDate;
import java.util.Collection;
import java.util.List;
import java.util.UUID;

public interface JobRepository extends JpaRepository<Job, UUID>, JpaSpecificationExecutor<Job> {

    interface JobVersion {
        UUID getId();

        Instant getUpdatedAt();
    }

    /** BE-OPS-15: what the search index should contain. */
    @Query("select j.id as id, j.updatedAt as updatedAt from Job j where j.status = :status")
    List<JobVersion> findVersions(@Param("status") JobStatus status);

    interface PublishedPage extends JobVersion {
        UUID getCompanyId();
    }

    /** BE-JOB-25: pages of the sitemap. */
    @Query("select j.id as id, j.updatedAt as updatedAt, j.companyId as companyId from Job j where j.status = :status"
            + " order by j.publishedAt desc, j.id")
    List<PublishedPage> findPublishedPages(@Param("status") JobStatus status, Limit limit);

    interface StatusCount {
        JobStatus getStatus();

        long getTotal();
    }

    @Query("select j.status as status, count(j) as total from Job j group by j.status")
    List<StatusCount> countByStatus();

    @Query("select j.status as status, count(j) as total from Job j where j.companyId = :companyId group by j.status")
    List<StatusCount> countByStatusForCompany(@Param("companyId") UUID companyId);

    /** EXT-JOB-01: published offers whose deadline is between {@code from} and {@code to}, both included. */
    @Query("select count(j) from Job j where j.status = :status and j.applicationDeadline between :from and :to")
    long countClosingBetween(@Param("status") JobStatus status, @Param("from") LocalDate from, @Param("to") LocalDate to);

    @Query("select count(j) from Job j where j.companyId = :companyId and j.status = :status"
            + " and j.applicationDeadline between :from and :to")
    long countClosingBetweenForCompany(@Param("companyId") UUID companyId, @Param("status") JobStatus status,
                                       @Param("from") LocalDate from, @Param("to") LocalDate to);

    /** BE-COMP-13: offers of a site; user-service refuses to delete a site while a published one refers to it. */
    long countByCompanyIdAndStatus(UUID companyId, JobStatus status);

    /** Public API (BE-API-01). */
    Page<Job> findByCompanyId(UUID companyId, Pageable paging);

    long countBySiteIdAndStatus(UUID siteId, JobStatus status);

    /** BE-DASH-05: offers put online since {@code since}, still open or closed. */
    List<Job> findByPublishedAtGreaterThanEqualAndStatusIn(Instant since, Collection<JobStatus> statuses);

    /** BE-JOB-15. */
    List<Job> findByCompanyIdAndApprovalRequestedAtIsNotNullOrderByApprovalRequestedAt(UUID companyId);

    /** BE-JOB-14: scheduled offers whose date has come. */
    List<Job> findByStatusAndPublishAtLessThanEqualAndApprovalRequestedAtIsNull(JobStatus status, Instant now);

    /** BE-JOB-14: touches nothing else: neither {@code updatedAt}, which would drop the cached match scores, nor a concurrent edit. */
    @Transactional
    @Modifying
    @Query("update Job j set j.expiryWarnedFor = :deadline where j.id = :id")
    void markExpiryWarned(@Param("id") UUID id, @Param("deadline") LocalDate deadline);

    List<Job> findByStatusAndApplicationDeadlineBetween(JobStatus status, LocalDate from, LocalDate to);

    /** EXT-JOB-01: offers still in {@code status} although their deadline is before {@code today}. */
    List<Job> findByStatusAndApplicationDeadlineBefore(JobStatus status, LocalDate today);
}
