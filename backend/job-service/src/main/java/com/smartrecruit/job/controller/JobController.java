package com.smartrecruit.job.controller;

import com.smartrecruit.job.dto.JobCreateRequest;
import com.smartrecruit.job.dto.JobResponse;
import com.smartrecruit.job.dto.JobStatusRequest;
import com.smartrecruit.job.exception.ApiException;
import com.smartrecruit.job.dto.JobSummaryResponse;
import com.smartrecruit.job.dto.PageResponse;
import com.smartrecruit.job.model.ContractType;
import com.smartrecruit.job.model.ExperienceLevel;
import com.smartrecruit.job.model.JobStatus;
import com.smartrecruit.job.model.WorkMode;
import com.smartrecruit.job.security.AuthenticatedUser;
import com.smartrecruit.job.service.JobPatchParser;
import com.smartrecruit.job.service.JobQueryService;
import com.smartrecruit.job.service.JobSearchCriteria;
import com.smartrecruit.job.service.JobService;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.Size;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import tools.jackson.databind.JsonNode;

import java.util.List;
import java.util.UUID;

/**
 * Offers API. {@code GET /api/v1/jobs/recommendations} lives in {@link RecommendationController} and
 * {@code GET /api/v1/jobs/saved} in {@link SavedJobController}; their literal paths win over {@code /{id}}.
 */
@RestController
@RequestMapping("/api/v1/jobs")
@RequiredArgsConstructor
public class JobController {

    private final JobService jobService;
    private final JobPatchParser patchParser;
    private final JobQueryService queryService;

    /**
     * Search and filters, newest publication first — BE-JOB-04. {@code skills} is a comma-separated
     * list (the offer needs at least one of them).
     */
    @GetMapping
    public PageResponse<JobSummaryResponse> search(
            @AuthenticationPrincipal AuthenticatedUser user,
            @RequestParam(required = false) @Size(max = 100) String keyword,
            @RequestParam(required = false) @Size(max = 100) String location,
            @RequestParam(required = false) List<String> skills,
            @RequestParam(required = false) ContractType contractType,
            @RequestParam(required = false) ExperienceLevel experienceLevel,
            @RequestParam(required = false) String companyId,
            @RequestParam(required = false) JobStatus status,
            @RequestParam(required = false) WorkMode workMode,
            @RequestParam(required = false) @Min(0) Integer minSalary,
            @RequestParam(required = false) @Size(max = 100) String language,
            @RequestParam(required = false) @Size(max = 100) String category,
            @RequestParam(required = false) @Size(max = 100) String tag,
            @RequestParam(required = false) @Size(max = 100) String benefit,
            @RequestParam(defaultValue = "0") @Min(0) int page,
            @RequestParam(defaultValue = "20") @Min(1) @Max(50) int size) {
        return queryService.search(user,
                new JobSearchCriteria(keyword, location, skills, contractType, experienceLevel, companyId, status,
                        workMode, minSalary, language, category, tag, benefit),
                page, size);
    }

    /** One offer, also for visitors (BE-JOB-08); unpublished ones only for their company and admins — BE-JOB-05. */
    @GetMapping("/{id}")
    public JobSummaryResponse get(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id) {
        return queryService.get(AuthenticatedUser.orVisitor(user), id);
    }

    /** Publishes an offer for the recruiter's company — BE-JOB-01; 403 until the email is verified (BE-AUTH-08). */
    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    @PreAuthorize("hasRole('RECRUITER')")
    public JobResponse publish(@AuthenticationPrincipal AuthenticatedUser user,
                               @Valid @RequestBody JobCreateRequest request) {
        requireVerifiedEmail(user);
        return jobService.publish(user.id(), request);
    }

    /** Partial update (JSON Merge Patch) of an offer of the recruiter's company — BE-JOB-02. */
    @PatchMapping("/{id}")
    @PreAuthorize("hasRole('RECRUITER')")
    public JobResponse update(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id,
                              @RequestBody JsonNode body) {
        return jobService.update(user.id(), id, patchParser.parse(body));
    }

    /** Deletes a draft offer of the recruiter's company (other statuses: 409, close them instead). */
    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @PreAuthorize("hasRole('RECRUITER')")
    public void delete(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id) {
        jobService.delete(user.id(), id);
    }

    /** Copies an offer of the recruiter's company as a new draft — EXT-JOB-01. */
    @PostMapping("/{id}/duplicate")
    @ResponseStatus(HttpStatus.CREATED)
    @PreAuthorize("hasRole('RECRUITER')")
    public JobResponse duplicate(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id) {
        return jobService.duplicate(user.id(), id);
    }

    /** Publishes, closes or reopens an offer — BE-JOB-03; publishing needs a verified email (BE-AUTH-08). */
    @PatchMapping("/{id}/status")
    @PreAuthorize("hasRole('RECRUITER')")
    public JobResponse changeStatus(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id,
                                    @Valid @RequestBody JobStatusRequest request) {
        if (request.status() == JobStatus.PUBLISHED) {
            requireVerifiedEmail(user);
        }
        return jobService.changeStatus(user.id(), id, request.status());
    }

    private static void requireVerifiedEmail(AuthenticatedUser user) {
        if (!user.emailVerified()) {
            throw new ApiException(HttpStatus.FORBIDDEN, AuthenticatedUser.EMAIL_NOT_VERIFIED);
        }
    }
}
