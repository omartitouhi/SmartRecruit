package com.smartrecruit.application.dto;

import com.fasterxml.jackson.annotation.JsonInclude;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.time.Instant;
import java.util.List;

/**
 * Mirrors {@code MatchScore} in {@code DATA_MODEL.md} §4.1 — the response shape of
 * {@code POST /api/v1/ai/matching/score} in {@code ai-service}, embedded verbatim
 * into {@link com.smartrecruit.application.model.Application#getMatchScore()}.
 *
 * Any field added here must also be added to the Pydantic {@code MatchScore}
 * (ai-service/app/schemas/common.py) and to {@code MatchScore} in the frontend's
 * {@code src/types/contracts.ts} — see DATA_MODEL.md §5.
 *
 * AI-MATCH-05: {@code uncappedScore}, {@code cappedAt} and {@code missingMandatorySkills} are only present
 * when a mandatory skill of the offer is missing (score capped at 49); absent otherwise.
 * BE-FAIR-01: {@code engine}, {@code model} and {@code computedAt} record what produced the score.
 */
@JsonInclude(JsonInclude.Include.NON_NULL)
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class MatchScoreDto {

    private double score;
    private List<MatchCriterionDto> criteria;
    private Double uncappedScore;
    private Double cappedAt;
    private List<String> missingMandatorySkills;
    /** {@code rules} or {@code llm}; null on scores computed before BE-FAIR-01, like the two next ones. */
    private String engine;
    /** LLM used, only with the engine {@code llm}. */
    private String model;
    private Instant computedAt;

    public MatchScoreDto(double score, List<MatchCriterionDto> criteria) {
        this(score, criteria, null, null, null, null, null, null);
    }
}
