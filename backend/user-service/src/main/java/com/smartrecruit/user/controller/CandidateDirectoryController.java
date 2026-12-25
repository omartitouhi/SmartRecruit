package com.smartrecruit.user.controller;

import com.smartrecruit.user.audit.AuditAction;
import com.smartrecruit.user.audit.AuditEmitter;
import com.smartrecruit.user.dto.CandidateProfileResponse;
import com.smartrecruit.user.dto.CandidateSearchResult;
import com.smartrecruit.user.dto.PageResponse;
import com.smartrecruit.user.model.SkillLevel;
import com.smartrecruit.user.security.AuthenticatedUser;
import com.smartrecruit.user.service.AnonymousHiringGuard;
import com.smartrecruit.user.service.CandidateAccountDeletionService;
import com.smartrecruit.user.service.CandidateSearchService;
import lombok.RequiredArgsConstructor;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.UUID;

/**
 * Candidate profiles as seen by recruiters and admins: when reviewing an application, or
 * from the talent search.
 */
@RestController
@RequestMapping("/api/v1/users/candidates")
@PreAuthorize("hasAnyRole('RECRUITER', 'ADMIN')")
@RequiredArgsConstructor
public class CandidateDirectoryController {

    private final CandidateAccountDeletionService deletionService;
    private final CandidateSearchService searchService;
    private final AuditEmitter auditEmitter;
    private final AnonymousHiringGuard anonymousHiring;

    /** Talent search among the candidates who opted in — BE-USER-06. Opening a profile is what gets audited.
     *  Those an anonymous offer still hides from the company are left out (BE-APP-09). With {@code q}, a free description,
     *  the closest CVs come first (AI-SEARCH-01). */
    @GetMapping("/search")
    public PageResponse<CandidateSearchResult> search(@AuthenticationPrincipal AuthenticatedUser user,
                                                      @RequestParam(defaultValue = "") String q,
                                                      @RequestParam(defaultValue = "") List<String> skills,
                                                      @RequestParam(required = false) SkillLevel minLevel,
                                                      @RequestParam(defaultValue = "") String location,
                                                      @RequestParam(defaultValue = "0") int page,
                                                      @RequestParam(defaultValue = "20") int size) {
        if (!q.isBlank()) {
            return searchService.searchByMeaning(q, skills, minLevel, location, anonymousHiring.hiddenFrom(user), page, size);
        }
        return searchService.search(skills, minLevel, location, anonymousHiring.hiddenFrom(user), page, size);
    }

    /** Profile of a candidate, or {@code {"id": ..., "deleted": true}} if the account was deleted (BE-USER-04);
     *  without identity while an anonymous offer hides it (BE-APP-09). */
    @GetMapping("/{candidateId}")
    public CandidateProfileResponse get(@AuthenticationPrincipal AuthenticatedUser user,
                                        @PathVariable UUID candidateId) {
        CandidateProfileResponse profile = deletionService.viewCandidate(candidateId);
        auditEmitter.emit(user.id(), AuditAction.PROFILE_VIEWED, candidateId);
        return !profile.isDeleted() && anonymousHiring.hides(user, candidateId) ? profile.anonymized() : profile;
    }
}
