package com.smartrecruit.job.controller;

import com.smartrecruit.job.dto.PageResponse;
import com.smartrecruit.job.model.ContractType;
import com.smartrecruit.job.model.ExperienceLevel;
import com.smartrecruit.job.model.Job;
import com.smartrecruit.job.model.JobSkill;
import com.smartrecruit.job.model.JobStatus;
import com.smartrecruit.job.repository.JobRepository;
import com.smartrecruit.job.security.AuthenticatedUser;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import lombok.RequiredArgsConstructor;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

/** BE-API-01: offers of the company of an API key; contract in {@code frontend/public/public-api.yaml}. */
@RestController
@RequiredArgsConstructor
public class PublicApiController {

    /** Kept apart from {@code JobResponse}, which may change with the screens: outside tools rely on this one. */
    public record PublicJob(UUID id, String title, String description, JobStatus status, ContractType contractType,
                            ExperienceLevel experienceLevel, String location, List<String> skills, Integer salaryMin,
                            Integer salaryMax, Instant publishedAt, LocalDate applicationDeadline) {

        static PublicJob from(Job job) {
            return new PublicJob(job.getId(), job.getTitle(), job.getDescription(), job.getStatus(), job.getContractType(),
                    job.getExperienceLevel(), job.getLocation(), job.getRequiredSkills().stream().map(JobSkill::getName).toList(),
                    job.getSalaryMin(), job.getSalaryMax(), job.getPublishedAt(), job.getApplicationDeadline());
        }
    }

    private final JobRepository jobs;

    @GetMapping("/api/public/v1/jobs")
    @PreAuthorize("hasRole('PARTNER')")
    @Transactional(readOnly = true)
    public PageResponse<PublicJob> jobs(@AuthenticationPrincipal AuthenticatedUser company,
                                        @RequestParam(defaultValue = "0") @Min(0) int page,
                                        @RequestParam(defaultValue = "50") @Min(1) @Max(100) int size) {
        return PageResponse.of(jobs.findByCompanyId(company.id(), PageRequest.of(page, size, Sort.by("id"))), PublicJob::from);
    }
}
