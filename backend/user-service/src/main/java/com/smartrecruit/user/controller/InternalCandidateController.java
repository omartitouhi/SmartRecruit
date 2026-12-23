package com.smartrecruit.user.controller;

import com.smartrecruit.user.audit.AuditAction;
import com.smartrecruit.user.audit.AuditEmitter;
import com.smartrecruit.user.dto.CandidatePreferences;
import com.smartrecruit.user.dto.CandidateReadinessResponse;
import com.smartrecruit.user.exception.ApiException;
import com.smartrecruit.user.repository.CandidateProfileRepository;
import com.smartrecruit.user.repository.RecruiterProfileRepository;
import com.smartrecruit.user.service.CandidateAccountDeletionService;
import com.smartrecruit.user.service.CandidateProfileService;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import java.util.UUID;

/**
 * Backend-to-backend candidate endpoints; {@code /internal/**} is not routed by the api-gateway and
 * requires a signed {@code SERVICE} identity.
 */
@RestController
@RequestMapping("/internal/v1/candidates")
@PreAuthorize("hasRole('SERVICE')")
@RequiredArgsConstructor
public class InternalCandidateController {

    private final CandidateProfileRepository profileRepository;
    private final CandidateProfileService profileService;
    private final RecruiterProfileRepository recruiterProfileRepository;
    private final CandidateAccountDeletionService deletionService;
    private final AuditEmitter auditEmitter;

    /** Used by application-service to check a candidate can apply; 404 if there is no profile. */
    @GetMapping("/{id}/readiness")
    @Transactional(readOnly = true)
    public CandidateReadinessResponse readiness(@PathVariable UUID id) {
        return profileRepository.findById(id).map(CandidateReadinessResponse::from)
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "Profil candidat introuvable"));
    }

    /** Name written in the CSV export of the applications (BE-DASH-04); 404 once the account is deleted. */
    @GetMapping("/{id}/name")
    @Transactional(readOnly = true)
    public CandidateName name(@PathVariable UUID id) {
        return profileRepository.findById(id).map(profile -> new CandidateName(profile.getFirstName(), profile.getLastName()))
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "Profil candidat introuvable"));
    }

    public record CandidateName(String firstName, String lastName) {
    }

    /**
     * Job preferences and availability of a candidate, for ai-service recommendations (BE-USER-13,
     * used by AI-REC-05); 404 if there is no profile.
     */
    @GetMapping("/{id}/preferences")
    public CandidatePreferences preferences(@PathVariable UUID id) {
        return profileService.preferences(id);
    }

    /**
     * Automatic GDPR purge (BE-SEC-06), called by auth-service for a candidate inactive for the retention
     * period: same erasure as the right to be forgotten (BE-USER-04, propagated by BE-SEC-02), audited
     * {@code ACCOUNT_PURGED_INACTIVE} with the SYSTEM actor. Idempotent (204, audited once); 409 for a
     * recruiter, whose account is never purged.
     */
    @PostMapping("/{id}/inactivity-purge")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void purgeInactive(@PathVariable UUID id) {
        if (recruiterProfileRepository.existsById(id)) {
            throw new ApiException(HttpStatus.CONFLICT, "Seuls les comptes candidats sont purgés pour inactivité");
        }
        if (deletionService.deleteAccount(id)) {
            auditEmitter.emit(AuditEmitter.SYSTEM_ACTOR, AuditAction.ACCOUNT_PURGED_INACTIVE, id);
        }
    }
}
