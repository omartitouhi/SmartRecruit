package com.smartrecruit.job.controller;

import com.smartrecruit.job.dto.SkillBadgeResponse;
import com.smartrecruit.job.security.AuthenticatedUser;
import com.smartrecruit.job.service.SkillBadgeService;
import lombok.RequiredArgsConstructor;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.UUID;

/** Verified skill badges (BE-JOB-12), shown next to the skills of a candidate profile. */
@RestController
@RequiredArgsConstructor
public class SkillBadgeController {

    private final SkillBadgeService badgeService;

    @GetMapping("/api/v1/jobs/badges/me")
    @PreAuthorize("hasRole('CANDIDATE')")
    public List<SkillBadgeResponse> myBadges(@AuthenticationPrincipal AuthenticatedUser user) {
        return badgeService.list(user.id());
    }

    @GetMapping("/api/v1/jobs/badges/candidates/{candidateId}")
    @PreAuthorize("hasAnyRole('RECRUITER', 'ADMIN')")
    public List<SkillBadgeResponse> candidateBadges(@PathVariable UUID candidateId) {
        return badgeService.list(candidateId);
    }
}
