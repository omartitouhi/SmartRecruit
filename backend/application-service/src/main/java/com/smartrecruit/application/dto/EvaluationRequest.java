package com.smartrecruit.application.dto;

import com.smartrecruit.application.model.EvaluationRecommendation;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import java.util.Map;

/**
 * Body of {@code PUT /api/v1/applications/{id}/evaluations/me} (BE-INT-03): a 1..5 score for each criterion of
 * {@link com.smartrecruit.application.model.InterviewCriterion}, checked by the service.
 */
public record EvaluationRequest(
        @NotNull(message = "Les notes par critère sont obligatoires") Map<String, Integer> scores,
        @NotBlank(message = "L'avis est obligatoire")
        @Size(max = 2000, message = "L'avis ne doit pas dépasser 2000 caractères") String opinion,
        @NotNull(message = "La recommandation est obligatoire (FAVORABLE, RESERVE ou DEFAVORABLE)")
        EvaluationRecommendation recommendation) {
}
