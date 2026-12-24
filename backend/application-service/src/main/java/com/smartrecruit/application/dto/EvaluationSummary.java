package com.smartrecruit.application.dto;

import com.smartrecruit.application.model.EvaluationRecommendation;

import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * Team synthesis of the interview evaluations (BE-INT-03): averages rounded to 1 decimal, null without evaluation.
 *
 * @param round           round of interviews (BE-PIPE-03)
 * @param criteria        every criterion of the grid, in order: the default ones, or those of the stage
 * @param recommendations count per recommendation, every value present
 * @param evaluations     each recruiter's evaluation, oldest first (the opinions with their author)
 */
public record EvaluationSummary(UUID applicationId, int round, int count, List<CriterionAverage> criteria, Double overallAverage,
                                Map<EvaluationRecommendation, Long> recommendations,
                                List<EvaluationResponse> evaluations) {

    /** @param current false for a criterion scored before the grid changed, or in an earlier round: it can no longer be scored */
    public record CriterionAverage(String key, String label, Double average, boolean current) {
    }
}
