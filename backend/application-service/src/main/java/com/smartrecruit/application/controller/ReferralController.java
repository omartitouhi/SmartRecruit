package com.smartrecruit.application.controller;

import com.smartrecruit.application.dto.ReferralRequest;
import com.smartrecruit.application.dto.ReferralResponse;
import com.smartrecruit.application.security.AuthenticatedUser;
import com.smartrecruit.application.service.ReferralService;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.UUID;

/** Referrals of a company (BE-APP-10). */
@RestController
@RequestMapping("/api/v1/applications/referrals")
@PreAuthorize("hasRole('RECRUITER')")
@RequiredArgsConstructor
public class ReferralController {

    private final ReferralService referrals;

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public ReferralResponse refer(@AuthenticationPrincipal AuthenticatedUser user, @Valid @RequestBody ReferralRequest request) {
        return ReferralResponse.from(referrals.refer(user.id(), request));
    }

    @GetMapping
    public List<ReferralResponse> ofJob(@AuthenticationPrincipal AuthenticatedUser user, @RequestParam UUID jobId) {
        return referrals.ofJob(user.id(), jobId).stream().map(ReferralResponse::from).toList();
    }
}
