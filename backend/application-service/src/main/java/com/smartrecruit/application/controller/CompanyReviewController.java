package com.smartrecruit.application.controller;

import com.smartrecruit.application.dto.ReviewDtos.CompanyReviews;
import com.smartrecruit.application.dto.ReviewDtos.ModeratedReview;
import com.smartrecruit.application.dto.ReviewDtos.ModerationPage;
import com.smartrecruit.application.dto.ReviewDtos.MyReview;
import com.smartrecruit.application.dto.ReviewDtos.ReportRequest;
import com.smartrecruit.application.dto.ReviewDtos.ReviewModerationRequest;
import com.smartrecruit.application.dto.ReviewDtos.ReviewRequest;
import com.smartrecruit.application.model.ReviewStatus;
import com.smartrecruit.application.security.AuthenticatedUser;
import com.smartrecruit.application.service.CompanyReviewService;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.UUID;

/** BE-COMP-06 — reviews of companies by their former applicants, published after moderation. */
@RestController
@RequestMapping("/api/v1/applications")
@RequiredArgsConstructor
public class CompanyReviewController {

    /** Queues of the moderation page. */
    public enum Queue {
        PENDING, REPORTED, PUBLISHED, HIDDEN
    }

    private final CompanyReviewService reviewService;

    /** 403 unless the application is the caller's and accepted or rejected; 409 for a second review. */
    @PostMapping("/{id}/review")
    @PreAuthorize("hasRole('CANDIDATE')")
    @ResponseStatus(HttpStatus.CREATED)
    public MyReview post(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id,
                         @Valid @RequestBody ReviewRequest request) {
        return reviewService.post(user.id(), id, request);
    }

    @GetMapping("/reviews/me")
    @PreAuthorize("hasRole('CANDIDATE')")
    public List<MyReview> mine(@AuthenticationPrincipal AuthenticatedUser user) {
        return reviewService.mine(user.id());
    }

    /** Published reviews and averages of a company, for any connected user. */
    @GetMapping("/reviews")
    public CompanyReviews ofCompany(@RequestParam UUID companyId, @RequestParam(defaultValue = "0") @Min(0) int page,
                                    @RequestParam(defaultValue = "10") @Min(1) @Max(50) int size) {
        return reviewService.ofCompany(companyId, page, size);
    }

    @PostMapping("/reviews/{id}/report")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void report(@PathVariable UUID id, @Valid @RequestBody ReportRequest request) {
        reviewService.report(id, request.reason());
    }

    @GetMapping("/reviews/moderation")
    @PreAuthorize("hasRole('ADMIN')")
    public ModerationPage queue(@RequestParam(defaultValue = "PENDING") Queue status,
                                @RequestParam(defaultValue = "0") @Min(0) int page,
                                @RequestParam(defaultValue = "20") @Min(1) @Max(50) int size) {
        return reviewService.queue(status == Queue.REPORTED ? null : ReviewStatus.valueOf(status.name()), page, size);
    }

    @PatchMapping("/reviews/{id}/moderation")
    @PreAuthorize("hasRole('ADMIN')")
    public ModeratedReview moderate(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id,
                                    @Valid @RequestBody ReviewModerationRequest request) {
        return reviewService.moderate(user.id(), id, request);
    }
}
