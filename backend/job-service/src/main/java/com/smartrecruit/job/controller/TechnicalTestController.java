package com.smartrecruit.job.controller;

import com.smartrecruit.job.dto.TechnicalTestDtos.MyTest;
import com.smartrecruit.job.dto.TechnicalTestDtos.RunningTest;
import com.smartrecruit.job.dto.TechnicalTestDtos.TestAnswers;
import com.smartrecruit.job.dto.TechnicalTestDtos.TestDefinition;
import com.smartrecruit.job.dto.TechnicalTestDtos.TestResult;
import com.smartrecruit.job.security.AuthenticatedUser;
import com.smartrecruit.job.service.TechnicalTestService;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Size;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.UUID;

/** Technical test of an offer (BE-JOB-11). */
@RestController
@RequestMapping("/api/v1/jobs")
@RequiredArgsConstructor
public class TechnicalTestController {

    private final TechnicalTestService tests;

    @PutMapping("/{id}/test")
    @PreAuthorize("hasRole('RECRUITER')")
    public TestDefinition define(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id,
                                 @Valid @RequestBody TestDefinition definition) {
        return tests.define(user.id(), id, definition);
    }

    @GetMapping("/{id}/test")
    @PreAuthorize("hasRole('RECRUITER')")
    public TestDefinition definition(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id) {
        return tests.definition(user.id(), id);
    }

    @DeleteMapping("/{id}/test")
    @PreAuthorize("hasRole('RECRUITER')")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void delete(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id) {
        tests.delete(user.id(), id);
    }

    @GetMapping("/{id}/test/results")
    @PreAuthorize("hasRole('RECRUITER')")
    public List<TestResult> results(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id) {
        return tests.results(user.id(), id);
    }

    @GetMapping("/tests/me")
    @PreAuthorize("hasRole('CANDIDATE')")
    public List<MyTest> mine(@AuthenticationPrincipal AuthenticatedUser user, @RequestParam @Size(max = 100) List<UUID> jobIds) {
        return tests.mine(user.id(), jobIds);
    }

    @PostMapping("/{id}/test/start")
    @PreAuthorize("hasRole('CANDIDATE')")
    public RunningTest start(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id) {
        return tests.start(user.id(), id);
    }

    @PostMapping("/{id}/test/submit")
    @PreAuthorize("hasRole('CANDIDATE')")
    public MyTest submit(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id,
                         @Valid @RequestBody TestAnswers request) {
        return tests.submit(user.id(), id, request.answers());
    }
}
