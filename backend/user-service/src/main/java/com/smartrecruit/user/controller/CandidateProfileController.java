package com.smartrecruit.user.controller;

import com.smartrecruit.user.audit.AuditAction;
import com.smartrecruit.user.audit.AuditEmitter;
import com.smartrecruit.user.dto.CandidatePreferencesRequest;
import com.smartrecruit.user.dto.CandidateProfileRequest;
import com.smartrecruit.user.dto.CandidateProfileResponse;
import com.smartrecruit.user.dto.ProfileVisibility;
import com.smartrecruit.user.exception.ApiException;
import com.smartrecruit.user.gdpr.PersonalDataExportService;
import com.smartrecruit.user.security.AuthenticatedUser;
import com.smartrecruit.user.service.CandidateAccountDeletionService;
import com.smartrecruit.user.service.CandidateProfilePatchParser;
import com.smartrecruit.user.service.CandidateProfileService;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.CacheControl;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import tools.jackson.databind.JsonNode;

import java.time.Clock;
import java.time.LocalDate;
import java.util.Map;

/**
 * Profile of the connected candidate. The profile id is the account id from the access token,
 * so a candidate can only ever read or write their own profile.
 */
@RestController
@RequestMapping("/api/v1/users/candidates/me")
@PreAuthorize("hasRole('CANDIDATE')")
@RequiredArgsConstructor
public class CandidateProfileController {

    private final CandidateProfileService profileService;
    private final CandidateProfilePatchParser patchParser;
    private final CandidateAccountDeletionService deletionService;
    private final PersonalDataExportService exportService;
    private final AuditEmitter auditEmitter;
    private final Clock clock;

    /** Current profile of the connected candidate — BE-USER-03. */
    @GetMapping
    public CandidateProfileResponse get(@AuthenticationPrincipal AuthenticatedUser user) {
        return profileService.get(user.id());
    }

    /** Partial update (JSON Merge Patch): only the fields present in the body change — BE-USER-03. */
    @PatchMapping
    public CandidateProfileResponse patch(@AuthenticationPrincipal AuthenticatedUser user,
                                          @RequestBody JsonNode body) {
        return profileService.patch(user.id(), patchParser.parse(body));
    }

    /** Replaces the job preferences and availability — BE-USER-13. 404 until the profile is created. */
    @PutMapping("/preferences")
    public CandidateProfileResponse updatePreferences(@AuthenticationPrincipal AuthenticatedUser user,
                                                      @Valid @RequestBody CandidatePreferencesRequest request) {
        return profileService.updatePreferences(user.id(), request);
    }

    /** Which fields recruiters see — BE-USER-15 — and the talent search opt-in — BE-USER-06. 404 until the profile is created. */
    @PutMapping("/visibility")
    public CandidateProfileResponse updateVisibility(@AuthenticationPrincipal AuthenticatedUser user,
                                                     @Valid @RequestBody ProfileVisibility request) {
        return profileService.updateVisibility(user.id(), request);
    }

    /**
     * Right of access and portability — BE-USER-05: JSON archive of everything SmartRecruit holds about the
     * candidate, downloaded as {@code smartrecruit-export-<date>.json}. Audited ({@code PERSONAL_DATA_EXPORTED}).
     */
    @GetMapping("/export")
    public ResponseEntity<Map<String, Object>> export(@AuthenticationPrincipal AuthenticatedUser user) {
        Map<String, Object> archive = exportService.export(user.id());
        auditEmitter.emit(user.id(), AuditAction.PERSONAL_DATA_EXPORTED, user.id());
        String filename = "smartrecruit-export-" + LocalDate.now(clock) + ".json";
        return ResponseEntity.ok()
                .header(HttpHeaders.CONTENT_DISPOSITION,
                        ContentDisposition.attachment().filename(filename).build().toString())
                .cacheControl(CacheControl.noStore())
                .contentType(MediaType.APPLICATION_JSON)
                .body(archive);
    }

    /**
     * Right to be forgotten — BE-USER-04. The explicit {@code confirm=true} guards against an
     * accidental call; profile and CV are deleted immediately.
     */
    @DeleteMapping
    public ResponseEntity<Void> deleteAccount(@AuthenticationPrincipal AuthenticatedUser user,
                                              @RequestParam(name = "confirm", defaultValue = "false") boolean confirm) {
        if (!confirm) {
            throw new ApiException(HttpStatus.BAD_REQUEST,
                    "Suppression non confirmée : rappelez l'endpoint avec ?confirm=true");
        }
        deletionService.deleteAccount(user.id());
        return ResponseEntity.noContent().build();
    }

    /** Creates (201) or fully replaces (200) the profile — BE-USER-01. */
    @PutMapping
    public ResponseEntity<CandidateProfileResponse> createOrReplace(@AuthenticationPrincipal AuthenticatedUser user,
                                                                    @Valid @RequestBody CandidateProfileRequest request) {
        CandidateProfileService.SaveResult result = profileService.createOrReplace(user.id(), request);
        return ResponseEntity.status(result.created() ? HttpStatus.CREATED : HttpStatus.OK).body(result.profile());
    }
}
