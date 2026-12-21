package com.smartrecruit.job.repository;

import com.smartrecruit.job.model.JobCover;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.UUID;

/** Cover images (BE-JOB-23), keyed by the id of their offer. */
public interface JobCoverRepository extends JpaRepository<JobCover, UUID> {
}
