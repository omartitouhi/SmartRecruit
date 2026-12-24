package com.smartrecruit.application.controller;

import com.smartrecruit.application.model.Application;
import com.smartrecruit.application.model.ApplicationStatus;
import com.smartrecruit.application.repository.ApplicationRepository;
import com.smartrecruit.application.security.AuthenticatedUser;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import lombok.RequiredArgsConstructor;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

/**
 * BE-API-01: applications received by the company of an API key; contract in {@code frontend/public/public-api.yaml}.
 * No name nor contact details: the candidates agreed to share them on the platform, and some offers are anonymous.
 */
@RestController
@RequiredArgsConstructor
public class PublicApiController {

    public record PublicApplication(UUID id, UUID jobId, UUID candidateId, ApplicationStatus status, Instant appliedAt, Double matchScore) {

        static PublicApplication from(Application a) {
            return new PublicApplication(a.getId(), a.getJobId(), a.getCandidateId(), a.getStatus(), a.getAppliedAt(),
                    a.getMatchScore() == null ? null : Double.valueOf(a.getMatchScore().getScore()));
        }
    }

    public record PublicPage(List<PublicApplication> content, int page, int size, long totalElements, int totalPages) {
    }

    private final ApplicationRepository applications;

    @GetMapping("/api/public/v1/applications")
    @PreAuthorize("hasRole('PARTNER')")
    @Transactional(readOnly = true)
    public PublicPage applications(@AuthenticationPrincipal AuthenticatedUser company,
                                   @RequestParam(required = false) UUID jobId,
                                   @RequestParam(defaultValue = "0") @Min(0) int page,
                                   @RequestParam(defaultValue = "50") @Min(1) @Max(100) int size) {
        PageRequest paging = PageRequest.of(page, size, Sort.by("id"));
        Page<Application> found = jobId == null ? applications.findByCompanyId(company.id(), paging)
                : applications.findByCompanyIdAndJobId(company.id(), jobId, paging);
        return new PublicPage(found.map(PublicApplication::from).getContent(), page, size, found.getTotalElements(), found.getTotalPages());
    }
}
