package com.smartrecruit.user.controller;

import com.smartrecruit.user.dto.RecruiterProfileRequest;
import com.smartrecruit.user.dto.RecruiterProfileResponse;
import com.smartrecruit.user.exception.ApiException;
import com.smartrecruit.user.security.AuthenticatedUser;
import com.smartrecruit.user.service.CandidateAccountDeletionService;
import com.smartrecruit.user.service.RecruiterProfileService;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.UUID;

/**
 * Personal profile of recruiters (BE-COMP-08): photo, name, job title, contact and bio.
 */
@RestController
@RequestMapping("/api/v1/users/recruiters")
@RequiredArgsConstructor
public class RecruiterProfileController {

    private final RecruiterProfileService profileService;
    private final CandidateAccountDeletionService deletionService;

    @GetMapping("/me")
    @PreAuthorize("hasRole('RECRUITER')")
    public RecruiterProfileResponse getMine(@AuthenticationPrincipal AuthenticatedUser user) {
        return profileService.getMine(user.id());
    }

    /** Creates (201) or fully replaces (200) the profile of the connected recruiter. */
    @PutMapping("/me")
    @PreAuthorize("hasRole('RECRUITER')")
    public ResponseEntity<RecruiterProfileResponse> createOrReplace(@AuthenticationPrincipal AuthenticatedUser user,
                                                                    @Valid @RequestBody RecruiterProfileRequest request) {
        RecruiterProfileService.SaveResult result = profileService.createOrReplace(user.id(), request);
        return ResponseEntity.status(result.created() ? HttpStatus.CREATED : HttpStatus.OK).body(result.profile());
    }

    /**
     * Right to be forgotten for a recruiter: the profile is deleted immediately, the recruiter leaves
     * their company and the account is erased in auth-service (same propagation as candidates, BE-SEC-02).
     */
    @DeleteMapping("/me")
    @PreAuthorize("hasRole('RECRUITER')")
    public ResponseEntity<Void> deleteAccount(@AuthenticationPrincipal AuthenticatedUser user,
                                              @RequestParam(name = "confirm", defaultValue = "false") boolean confirm) {
        if (!confirm) {
            throw new ApiException(HttpStatus.BAD_REQUEST,
                    "Suppression non confirmée : rappelez l'endpoint avec ?confirm=true");
        }
        deletionService.deleteAccount(user.id());
        return ResponseEntity.noContent().build();
    }

    /** Public profile for any connected user; the phone number is hidden from candidates. */
    @GetMapping("/{id}")
    public RecruiterProfileResponse get(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id) {
        return profileService.view(id, user.role());
    }
}
