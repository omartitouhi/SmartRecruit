package com.smartrecruit.application.dto;

import com.smartrecruit.application.model.CompanyReview;
import com.smartrecruit.application.model.ReviewStatus;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import org.springframework.data.domain.Page;

import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/** Bodies of the company review endpoints (BE-COMP-06). */
public final class ReviewDtos {

    private ReviewDtos() {
    }

    public record ReviewRequest(
            @NotNull(message = "Les notes sont obligatoires") Map<String, Integer> ratings,
            @NotBlank(message = "Le commentaire est obligatoire")
            @Size(max = 2000, message = "Le commentaire ne doit pas dépasser 2000 caractères") String comment) {
    }

    public record ReportRequest(
            @NotBlank(message = "Le motif du signalement est obligatoire")
            @Size(max = 500, message = "Le motif ne doit pas dépasser 500 caractères") String reason) {
    }

    public record ReviewModerationRequest(
            @NotNull(message = "La décision est obligatoire") ReviewStatus status,
            @Size(max = 500, message = "Le motif ne doit pas dépasser 500 caractères") String reason) {
    }

    /** What everybody reads: nothing about the author, not even an id. */
    public record PublicReview(UUID id, Map<String, Integer> ratings, String comment, Instant createdAt) {

        public static PublicReview from(CompanyReview review) {
            return new PublicReview(review.getId(), review.getRatings(), review.getComment(), review.getCreatedAt());
        }
    }

    /** {@code average} is null without any published review. */
    public record CriterionRating(String key, String label, Double average) {
    }

    public record CompanyReviews(UUID companyId, long count, Double overallAverage, List<CriterionRating> criteria,
                                 List<PublicReview> content, int page, int size, int totalPages) {
    }

    /** A review as its author follows it. */
    public record MyReview(UUID id, UUID applicationId, UUID companyId, Map<String, Integer> ratings, String comment,
                           ReviewStatus status, Instant createdAt, String moderationReason) {

        public static MyReview from(CompanyReview review) {
            return new MyReview(review.getId(), review.getApplicationId(), review.getCompanyId(), review.getRatings(),
                    review.getComment(), review.getStatus(), review.getCreatedAt(), review.getModerationReason());
        }
    }

    /** A review as admins moderate it: still without its author. */
    public record ModeratedReview(UUID id, UUID companyId, Map<String, Integer> ratings, String comment,
                                  ReviewStatus status, Instant createdAt, Instant reportedAt, String reportReason,
                                  Instant moderatedAt, String moderationReason) {

        public static ModeratedReview from(CompanyReview review) {
            return new ModeratedReview(review.getId(), review.getCompanyId(), review.getRatings(), review.getComment(),
                    review.getStatus(), review.getCreatedAt(), review.getReportedAt(), review.getReportReason(),
                    review.getModeratedAt(), review.getModerationReason());
        }
    }

    public record ModerationPage(List<ModeratedReview> content, int page, int size, long totalElements, int totalPages) {

        public static ModerationPage of(Page<CompanyReview> page) {
            return new ModerationPage(page.map(ModeratedReview::from).getContent(), page.getNumber(), page.getSize(),
                    page.getTotalElements(), page.getTotalPages());
        }
    }
}
