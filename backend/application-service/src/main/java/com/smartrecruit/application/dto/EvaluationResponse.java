package com.smartrecruit.application.dto;

import com.smartrecruit.application.model.EvaluationRecommendation;
import com.smartrecruit.application.model.InterviewEvaluation;

import java.time.Instant;
import java.util.Map;
import java.util.UUID;

/** {@code InterviewEvaluation} of {@code API_CONTRACTS.md} §7.7 (BE-INT-03). */
public record EvaluationResponse(UUID id, UUID applicationId, UUID authorId, int round, Map<String, Integer> scores,
                                 String opinion, EvaluationRecommendation recommendation, Instant createdAt,
                                 Instant updatedAt) {

    public static EvaluationResponse from(InterviewEvaluation evaluation) {
        return new EvaluationResponse(evaluation.getId(), evaluation.getApplicationId(), evaluation.getAuthorId(),
                evaluation.getRound(),
                evaluation.getScores(), evaluation.getOpinion(), evaluation.getRecommendation(),
                evaluation.getCreatedAt(), evaluation.getUpdatedAt());
    }
}
