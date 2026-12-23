package com.smartrecruit.job.repository;

import com.smartrecruit.job.model.JobReport;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

public interface JobReportRepository extends JpaRepository<JobReport, UUID> {

    boolean existsByJobIdAndCandidateId(UUID jobId, UUID candidateId);

    List<JobReport> findByClosedAtIsNullOrderByCreatedAtDesc();

    List<JobReport> findByCandidateIdOrderByCreatedAtDesc(UUID candidateId);

    @Modifying
    @Query("update JobReport r set r.closedAt = :now where r.jobId = :jobId and r.closedAt is null")
    int close(@Param("jobId") UUID jobId, @Param("now") Instant now);

    @Modifying
    @Query("delete from JobReport r where r.candidateId = :candidateId")
    int deleteByCandidateId(@Param("candidateId") UUID candidateId);
}
