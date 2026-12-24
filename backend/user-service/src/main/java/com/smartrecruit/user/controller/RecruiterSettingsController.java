package com.smartrecruit.user.controller;

import com.smartrecruit.user.dto.RecruiterSettingsDto;
import com.smartrecruit.user.repository.RecruiterSettingsRepository;
import com.smartrecruit.user.security.AuthenticatedUser;
import com.smartrecruit.user.service.DeletedAccountGuard;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

import java.util.UUID;

/** Signature, availability and notification preferences of a recruiter (BE-COMP-09, BE-COMP-10). */
@RestController
@RequiredArgsConstructor
public class RecruiterSettingsController {

    private final RecruiterSettingsRepository settings;
    private final DeletedAccountGuard deletionGuard;

    @GetMapping("/api/v1/users/recruiters/me/settings")
    @PreAuthorize("hasRole('RECRUITER')")
    public RecruiterSettingsDto mine(@AuthenticationPrincipal AuthenticatedUser user) {
        return of(user.id());
    }

    @PutMapping("/api/v1/users/recruiters/me/settings")
    @PreAuthorize("hasRole('RECRUITER')")
    public RecruiterSettingsDto replace(@AuthenticationPrincipal AuthenticatedUser user,
                                        @Valid @RequestBody RecruiterSettingsDto request) {
        deletionGuard.ensureNotDeleted(user.id());
        return RecruiterSettingsDto.from(settings.save(request.toModel(user.id())));
    }

    /** For application-service; the defaults for an account without settings. Not routed by the api-gateway. */
    @GetMapping("/internal/v1/recruiters/{accountId}/settings")
    @PreAuthorize("hasRole('SERVICE')")
    public RecruiterSettingsDto internal(@PathVariable UUID accountId) {
        return of(accountId);
    }

    private RecruiterSettingsDto of(UUID accountId) {
        return RecruiterSettingsDto.from(settings.findById(accountId).orElse(null));
    }
}
