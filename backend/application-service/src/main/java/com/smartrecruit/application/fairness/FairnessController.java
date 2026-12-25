package com.smartrecruit.application.fairness;

import com.smartrecruit.application.fairness.HumanReviewDtos.AnswerRequest;
import com.smartrecruit.application.fairness.HumanReviewDtos.MyHumanReview;
import com.smartrecruit.application.fairness.HumanReviewDtos.ReviewRequest;
import com.smartrecruit.application.fairness.HumanReviewDtos.TeamHumanReview;
import com.smartrecruit.application.security.AuthenticatedUser;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.format.annotation.DateTimeFormat;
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

import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.List;
import java.util.UUID;

/** AI fairness centre: statistics by group (BE-FAIR-02) and human reviews asked by candidates (BE-FAIR-03). */
@RestController
@RequestMapping("/api/v1/applications")
@RequiredArgsConstructor
public class FairnessController {

    private static final Instant NO_START = Instant.EPOCH;
    private static final Instant NO_END = Instant.parse("9999-12-31T00:00:00Z");

    private final FairnessService fairness;
    private final HumanReviewService reviews;

    /** {@code from}/{@code to}: inclusive days (UTC) on the date of the application. */
    @GetMapping("/fairness")
    @PreAuthorize("hasAnyRole('RECRUITER', 'ADMIN')")
    public FairnessReport report(@AuthenticationPrincipal AuthenticatedUser user, @RequestParam(required = false) UUID jobId,
                                 @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
                                 @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to) {
        return fairness.report(user, jobId, from == null ? NO_START : from.atStartOfDay(ZoneOffset.UTC).toInstant(),
                to == null ? NO_END : to.plusDays(1).atStartOfDay(ZoneOffset.UTC).toInstant());
    }

    @PostMapping("/{id}/human-review")
    @PreAuthorize("hasRole('CANDIDATE')")
    @ResponseStatus(HttpStatus.CREATED)
    public MyHumanReview ask(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id,
                             @Valid @RequestBody ReviewRequest request) {
        return reviews.ask(user.id(), id, request.reason());
    }

    @GetMapping("/human-reviews/me")
    @PreAuthorize("hasRole('CANDIDATE')")
    public List<MyHumanReview> mine(@AuthenticationPrincipal AuthenticatedUser user) {
        return reviews.mine(user.id());
    }

    /** Reviews asked to the recruiter's company, those waiting first; one offer with {@code jobId}. */
    @GetMapping("/human-reviews")
    @PreAuthorize("hasRole('RECRUITER')")
    public List<TeamHumanReview> ofCompany(@AuthenticationPrincipal AuthenticatedUser user, @RequestParam(required = false) UUID jobId) {
        return reviews.ofCompany(user.id(), jobId);
    }

    @PatchMapping("/human-reviews/{id}")
    @PreAuthorize("hasRole('RECRUITER')")
    public TeamHumanReview answer(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id,
                                  @Valid @RequestBody AnswerRequest request) {
        return reviews.answer(user.id(), id, request.outcome(), request.message());
    }
}
