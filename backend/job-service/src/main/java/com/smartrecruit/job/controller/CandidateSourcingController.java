package com.smartrecruit.job.controller;

import com.smartrecruit.job.dto.RecommendedCandidate;
import com.smartrecruit.job.security.AuthenticatedUser;
import com.smartrecruit.job.service.CandidateSourcingService;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.UUID;

/** Candidates of the talent search for an offer of the recruiter's company. */
@RestController
@RequestMapping("/api/v1/jobs/{jobId}")
@PreAuthorize("hasRole('RECRUITER')")
@RequiredArgsConstructor
public class CandidateSourcingController {

    private final CandidateSourcingService sourcing;

    /** BE-REC-02. */
    @GetMapping("/recommended-candidates")
    public List<RecommendedCandidate> recommended(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID jobId) {
        return sourcing.recommend(user.id(), jobId);
    }

    @PutMapping("/invitations/{candidateId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void invite(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID jobId, @PathVariable UUID candidateId) {
        sourcing.invite(user.id(), jobId, candidateId);
    }
}
