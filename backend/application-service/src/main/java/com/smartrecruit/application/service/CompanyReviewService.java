package com.smartrecruit.application.service;

import com.smartrecruit.application.client.AuditClient;
import com.smartrecruit.application.dto.ReviewDtos.CompanyReviews;
import com.smartrecruit.application.dto.ReviewDtos.CriterionRating;
import com.smartrecruit.application.dto.ReviewDtos.ModeratedReview;
import com.smartrecruit.application.dto.ReviewDtos.ModerationPage;
import com.smartrecruit.application.dto.ReviewDtos.MyReview;
import com.smartrecruit.application.dto.ReviewDtos.PublicReview;
import com.smartrecruit.application.dto.ReviewDtos.ReviewModerationRequest;
import com.smartrecruit.application.dto.ReviewDtos.ReviewRequest;
import com.smartrecruit.application.exception.ApiException;
import com.smartrecruit.application.model.Application;
import com.smartrecruit.application.model.ApplicationStatus;
import com.smartrecruit.application.model.CompanyReview;
import com.smartrecruit.application.model.ReviewCriterion;
import com.smartrecruit.application.model.ReviewStatus;
import com.smartrecruit.application.repository.CompanyReviewRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;

import java.time.Clock;
import java.util.Arrays;
import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;

/**
 * BE-COMP-06 — reviews of companies. A candidate whose application ended (accepted or rejected) rates the company
 * once; an admin publishes or hides the review; a published one can be reported, which sends it back to the admins.
 */
@Service
@RequiredArgsConstructor
public class CompanyReviewService {

    static final String AUDIT_RESOURCE = "COMPANY_REVIEW";

    private static final Set<ApplicationStatus> FINISHED = Set.of(ApplicationStatus.ACCEPTED, ApplicationStatus.REJECTED);
    private static final List<String> CRITERIA = Arrays.stream(ReviewCriterion.values()).map(Enum::name).toList();

    private final CompanyReviewRepository reviews;
    private final ApplicationService applications;
    private final NotificationService notifications;
    private final AuditClient audit;
    private final Clock clock;

    public MyReview post(UUID candidateId, UUID applicationId, ReviewRequest request) {
        Application application = applications.findApplication(applicationId);
        if (!application.getCandidateId().equals(candidateId)) {
            throw new ApiException(HttpStatus.FORBIDDEN, "Cette candidature ne vous appartient pas");
        }
        if (!FINISHED.contains(application.getStatus())) {
            throw new ApiException(HttpStatus.FORBIDDEN,
                    "Vous pourrez donner votre avis une fois votre candidature acceptée ou refusée");
        }
        Map<String, Integer> ratings = checkedRatings(request.ratings());
        if (reviews.existsByApplicationId(applicationId)) {
            throw alreadyReviewed();
        }
        try {
            return MyReview.from(reviews.saveAndFlush(CompanyReview.builder().id(UUID.randomUUID())
                    .applicationId(applicationId).companyId(application.getCompanyId()).candidateId(candidateId)
                    .ratings(ratings).comment(request.comment().strip()).status(ReviewStatus.PENDING)
                    .createdAt(clock.instant()).build()));
        } catch (DataIntegrityViolationException e) {
            throw alreadyReviewed(); // sent twice at the same time
        }
    }

    public List<MyReview> mine(UUID candidateId) {
        return reviews.findByCandidateIdOrderByCreatedAtDesc(candidateId).stream().map(MyReview::from).toList();
    }

    /** Published reviews of a company, newest first, with the averages over all of them. */
    public CompanyReviews ofCompany(UUID companyId, int page, int size) {
        List<Map<String, Integer>> all = reviews.findByCompanyIdAndStatus(companyId, ReviewStatus.PUBLISHED).stream()
                .map(CompanyReview::getRatings).toList();
        List<CriterionRating> criteria = Arrays.stream(ReviewCriterion.values())
                .map(c -> new CriterionRating(c.name(), c.label(),
                        average(all.stream().map(ratings -> ratings.get(c.name())).toList())))
                .toList();
        Double overall = average(all.stream().map(Map::values).flatMap(Collection::stream).toList());
        Page<CompanyReview> found = reviews.findByCompanyIdAndStatusOrderByCreatedAtDescIdAsc(companyId,
                ReviewStatus.PUBLISHED, PageRequest.of(page, size));
        return new CompanyReviews(companyId, all.size(), overall, criteria,
                found.map(PublicReview::from).getContent(), page, size, found.getTotalPages());
    }

    /** Idempotent: the first reason is kept until an admin decides. The review stays visible meanwhile. */
    public void report(UUID reviewId, String reason) {
        CompanyReview review = reviews.findById(reviewId).filter(r -> r.getStatus() == ReviewStatus.PUBLISHED)
                .orElseThrow(CompanyReviewService::notFound);
        if (review.getReportedAt() == null) {
            review.setReportedAt(clock.instant());
            review.setReportReason(reason.strip());
            reviews.save(review);
        }
    }

    /** @param status null for the reported reviews */
    public ModerationPage queue(ReviewStatus status, int page, int size) {
        PageRequest paging = PageRequest.of(page, size);
        return ModerationPage.of(status == null ? reviews.findByReportedAtNotNullOrderByReportedAtAscIdAsc(paging)
                : reviews.findByStatusOrderByCreatedAtAscIdAsc(status, paging));
    }

    /** Publishes or hides a review, closes its report, tells its author and leaves an audit event. */
    public ModeratedReview moderate(UUID adminId, UUID reviewId, ReviewModerationRequest request) {
        if (request.status() == ReviewStatus.PENDING) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "Un avis se publie (PUBLISHED) ou se masque (HIDDEN)");
        }
        CompanyReview review = reviews.findById(reviewId).orElseThrow(CompanyReviewService::notFound);
        boolean hidden = request.status() == ReviewStatus.HIDDEN;
        boolean changed = review.getStatus() != request.status();
        review.setStatus(request.status());
        review.setReportedAt(null);
        review.setReportReason(null);
        review.setModeratedAt(clock.instant());
        review.setModerationReason(hidden ? ApplicationService.blankToNull(request.reason()) : null);
        CompanyReview saved = reviews.save(review);
        audit.record(adminId, hidden ? "COMPANY_REVIEW_HIDDEN" : "COMPANY_REVIEW_PUBLISHED", AUDIT_RESOURCE, reviewId);
        if (changed) {
            notifications.notify(review.getCandidateId(), hidden ? "REVIEW_HIDDEN" : "REVIEW_PUBLISHED",
                    hidden ? "Votre avis sur une entreprise a été masqué par la modération."
                            : "Votre avis sur une entreprise est publié. Merci !",
                    hidden ? "/candidate/applications" : "/candidate/companies/" + review.getCompanyId());
        }
        return ModeratedReview.from(saved);
    }

    private static ApiException notFound() {
        return new ApiException(HttpStatus.NOT_FOUND, "Avis introuvable");
    }

    private static ApiException alreadyReviewed() {
        return new ApiException(HttpStatus.CONFLICT, "Vous avez déjà donné votre avis pour cette candidature");
    }

    private static Map<String, Integer> checkedRatings(Map<String, Integer> ratings) {
        if (!ratings.keySet().equals(Set.copyOf(CRITERIA))) {
            throw new ApiException(HttpStatus.BAD_REQUEST,
                    "Notez chaque critère, et seulement eux : " + String.join(", ", CRITERIA));
        }
        Map<String, Integer> ordered = new LinkedHashMap<>();
        for (String criterion : CRITERIA) {
            Integer rating = ratings.get(criterion);
            if (rating == null || rating < 1 || rating > 5) {
                throw new ApiException(HttpStatus.BAD_REQUEST, "Chaque critère se note de 1 à 5");
            }
            ordered.put(criterion, rating);
        }
        return ordered;
    }

    private static Double average(List<Integer> values) {
        List<Integer> given = values.stream().filter(Objects::nonNull).toList();
        return given.isEmpty() ? null
                : Math.round(given.stream().mapToInt(Integer::intValue).average().orElseThrow() * 10) / 10.0;
    }
}
