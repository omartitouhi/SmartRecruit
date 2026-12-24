package com.smartrecruit.job.dto;

import com.smartrecruit.job.model.Job;
import com.smartrecruit.job.model.JobStatus;
import com.smartrecruit.job.model.ScreeningQuestion;

import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

/**
 * Minimal view of an offer for other services (application-service checks the company, status and
 * deadline — EXT-JOB-01 — and keys its match cache on {@code updatedAt}; {@code anonymous}: BE-APP-09).
 */
public record InternalJobResponse(UUID id, UUID companyId, String title, JobStatus status, Instant updatedAt,
                                  LocalDate applicationDeadline, boolean anonymous,
                                  UUID contactRecruiterId, List<ScreeningQuestion> screeningQuestions) {

    public static InternalJobResponse from(Job job) {
        return new InternalJobResponse(job.getId(), job.getCompanyId(), job.getTitle(), job.getStatus(),
                job.getUpdatedAt(), job.getApplicationDeadline(),
                Boolean.TRUE.equals(job.getAnonymous()), job.getContactRecruiterId(), job.questions());
    }
}
