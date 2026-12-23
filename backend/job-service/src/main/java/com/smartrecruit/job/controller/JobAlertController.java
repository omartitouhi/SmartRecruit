package com.smartrecruit.job.controller;

import com.smartrecruit.job.dto.JobAlertRequest;
import com.smartrecruit.job.dto.JobAlertResponse;
import com.smartrecruit.job.security.AuthenticatedUser;
import com.smartrecruit.job.service.JobAlertService;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.UUID;

/** Job alerts of the connected candidate (BE-JOB-07); the literal path wins over {@code GET /api/v1/jobs/{id}}. */
@RestController
@RequestMapping("/api/v1/jobs/alerts")
@PreAuthorize("hasRole('CANDIDATE')")
@RequiredArgsConstructor
public class JobAlertController {

    private final JobAlertService alerts;

    @GetMapping
    public List<JobAlertResponse> mine(@AuthenticationPrincipal AuthenticatedUser user) {
        return alerts.list(user.id());
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public JobAlertResponse create(@AuthenticationPrincipal AuthenticatedUser user, @Valid @RequestBody JobAlertRequest request) {
        return alerts.create(user.id(), request);
    }

    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void delete(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id) {
        alerts.delete(user.id(), id);
    }
}
