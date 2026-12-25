package com.smartrecruit.application.controller;

import com.smartrecruit.application.dto.PipelineDtos.PipelineRequest;
import com.smartrecruit.application.dto.PipelineDtos.PipelineResponse;
import com.smartrecruit.application.security.AuthenticatedUser;
import com.smartrecruit.application.service.PipelineService;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.UUID;

/** Stages and rules of the hiring pipeline (BE-PIPE-01, BE-PIPE-04). */
@RestController
@RequestMapping("/api/v1/applications/pipelines")
@PreAuthorize("hasRole('RECRUITER')")
@RequiredArgsConstructor
public class PipelineController {

    private final PipelineService pipelines;

    @GetMapping("/default")
    public PipelineResponse companyDefault(@AuthenticationPrincipal AuthenticatedUser user) {
        return PipelineResponse.of(pipelines.ofCompany(user.id()));
    }

    @PutMapping("/default")
    public PipelineResponse saveDefault(@AuthenticationPrincipal AuthenticatedUser user, @Valid @RequestBody PipelineRequest request) {
        return PipelineResponse.of(pipelines.saveDefault(user.id(), request));
    }

    @GetMapping("/jobs/{jobId}")
    @PreAuthorize("hasAnyRole('RECRUITER', 'ADMIN')")
    public PipelineResponse ofJob(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID jobId) {
        return PipelineResponse.of(pipelines.ofJob(user, jobId));
    }

    @PutMapping("/jobs/{jobId}")
    public PipelineResponse saveForJob(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID jobId,
                                       @Valid @RequestBody PipelineRequest request) {
        return PipelineResponse.of(pipelines.saveForJob(user.id(), jobId, request));
    }

    @DeleteMapping("/jobs/{jobId}")
    public PipelineResponse resetJob(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID jobId) {
        return PipelineResponse.of(pipelines.resetJob(user.id(), jobId));
    }
}
