package com.smartrecruit.application.fairness;

import com.smartrecruit.application.model.Application;
import com.smartrecruit.application.model.ApplicationStatus;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import java.time.Instant;
import java.util.UUID;

/** Bodies of the human review endpoints (BE-FAIR-03). */
public final class HumanReviewDtos {

    private HumanReviewDtos() {
    }

    public record ReviewRequest(@Size(max = 1000, message = "Le message ne doit pas dépasser 1000 caractères") String reason) {
    }

    public record AnswerRequest(
            @NotNull(message = "La décision est obligatoire") HumanReview.Outcome outcome,
            @NotBlank(message = "L'explication au candidat est obligatoire")
            @Size(max = 2000, message = "L'explication ne doit pas dépasser 2000 caractères") String message) {
    }

    /** What the candidate follows: never which recruiter answered. */
    public record MyHumanReview(UUID id, UUID applicationId, String reason, Instant requestedAt, Instant answeredAt,
                                HumanReview.Outcome outcome, String message) {

        public static MyHumanReview from(HumanReview review) {
            return new MyHumanReview(review.getId(), review.getApplicationId(), review.getReason(), review.getRequestedAt(),
                    review.getAnsweredAt(), review.getOutcome(), review.getMessage());
        }
    }

    /** @param decidedBy recruiter behind the last decision on the application, so that someone else can review it */
    public record TeamHumanReview(UUID id, UUID applicationId, UUID jobId, UUID candidateId, boolean anonymous,
                                  ApplicationStatus applicationStatus, Double score, UUID decidedBy, String reason,
                                  Instant requestedAt, Instant answeredAt, UUID answeredBy, HumanReview.Outcome outcome,
                                  String message) {

        static TeamHumanReview from(HumanReview review, Application application) {
            return new TeamHumanReview(review.getId(), review.getApplicationId(), review.getJobId(), review.getCandidateId(),
                    application.identityHidden(), application.getStatus(),
                    application.getMatchScore() == null ? null : Double.valueOf(application.getMatchScore().getScore()),
                    application.getStatus() == ApplicationStatus.REJECTED && !application.getStatusHistory().isEmpty()
                            ? application.getStatusHistory().getLast().getChangedBy() : null,
                    review.getReason(), review.getRequestedAt(), review.getAnsweredAt(), review.getAnsweredBy(),
                    review.getOutcome(), review.getMessage());
        }
    }
}
