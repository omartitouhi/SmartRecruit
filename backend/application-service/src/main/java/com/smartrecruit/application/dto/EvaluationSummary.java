package com.smartrecruit.application.dto;

import com.smartrecruit.application.model.EvaluationRecommendation;

import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * Team synthesis of the interview evaluations (BE-INT-03): averages rounded to 1 decimal, null without evaluation.
 *
 * @param criteria        every default criterion, in grid order
 * @param recommendations count per recommendation, every value present
 * @param evaluations     each recruiter's evaluation, oldest first (the opinions with their author)
 */
public record EvaluationSummary(UUID applicationId, int count, List<CriterionAverage> criteria, Double overallAverage,
                                Map<EvaluationRecommendation, Long> recommendations,
                                List<EvaluationResponse> evaluations) {

    public record CriterionAverage(String key, String label, Double average) {
    }
}
