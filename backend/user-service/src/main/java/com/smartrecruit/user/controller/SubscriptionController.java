package com.smartrecruit.user.controller;

import com.smartrecruit.user.dto.CompanyResponse;
import com.smartrecruit.user.dto.SubscriptionDtos.ApiKeyRequest;
import com.smartrecruit.user.dto.SubscriptionDtos.ApiKeyResponse;
import com.smartrecruit.user.dto.SubscriptionDtos.KeyOwner;
import com.smartrecruit.user.dto.SubscriptionDtos.PlanRequest;
import com.smartrecruit.user.security.AuthenticatedUser;
import com.smartrecruit.user.service.SubscriptionService;
import jakarta.validation.Valid;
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
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.UUID;

/** BE-SUB-01, BE-API-01. */
@RestController
@RequiredArgsConstructor
public class SubscriptionController {

    private static final String COMPANY = "/api/v1/users/companies/{id}";

    private final SubscriptionService subscriptions;

    @PutMapping(COMPANY + "/plan")
    @PreAuthorize("hasRole('RECRUITER')")
    public CompanyResponse changePlan(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id,
                                      @Valid @RequestBody PlanRequest request) {
        return subscriptions.changePlan(user.id(), id, request.plan());
    }

    @GetMapping(COMPANY + "/api-keys")
    @PreAuthorize("hasRole('RECRUITER')")
    public List<ApiKeyResponse> keys(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id) {
        return subscriptions.keys(user.id(), id);
    }

    @PostMapping(COMPANY + "/api-keys")
    @PreAuthorize("hasRole('RECRUITER')")
    @ResponseStatus(HttpStatus.CREATED)
    public ApiKeyResponse createKey(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id,
                                    @Valid @RequestBody ApiKeyRequest request) {
        return subscriptions.createKey(user.id(), id, request.name());
    }

    @DeleteMapping(COMPANY + "/api-keys/{keyId}")
    @PreAuthorize("hasRole('RECRUITER')")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void revokeKey(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id, @PathVariable UUID keyId) {
        subscriptions.revokeKey(user.id(), id, keyId);
    }

    @GetMapping("/internal/v1/api-keys/{hash}")
    @PreAuthorize("hasRole('SERVICE')")
    public KeyOwner owner(@PathVariable String hash) {
        return subscriptions.ownerOf(hash);
    }
}
