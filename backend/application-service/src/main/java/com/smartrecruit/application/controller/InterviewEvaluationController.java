package com.smartrecruit.application.controller;

import com.smartrecruit.application.dto.EvaluationRequest;
import com.smartrecruit.application.dto.EvaluationResponse;
import com.smartrecruit.application.dto.EvaluationSummary;
import com.smartrecruit.application.security.AuthenticatedUser;
import com.smartrecruit.application.service.InterviewEvaluationService;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.UUID;

/** BE-INT-03 — interview evaluation grid of the hiring team; never for the candidate. */
@RestController
@RequestMapping("/api/v1/applications/{id}/evaluations")
@RequiredArgsConstructor
public class InterviewEvaluationController {

    private final InterviewEvaluationService evaluationService;

    @GetMapping
    @PreAuthorize("hasAnyRole('RECRUITER', 'ADMIN')")
    public EvaluationSummary summary(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id,
                                     @RequestParam(required = false) Integer round) {
        return evaluationService.summary(user, id, round);
    }

    @PutMapping("/me")
    @PreAuthorize("hasRole('RECRUITER')")
    public EvaluationResponse upsertMine(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id,
                                         @Valid @RequestBody EvaluationRequest request) {
        return EvaluationResponse.from(evaluationService.upsert(user.id(), id, request));
    }
}
