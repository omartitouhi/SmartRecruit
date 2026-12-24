package com.smartrecruit.application.client;

import com.smartrecruit.application.client.CandidateReadinessClient.CandidateLanguage;
import com.smartrecruit.application.client.CandidateReadinessClient.CandidateSkill;
import com.smartrecruit.application.dto.MatchScoreDto;
import com.smartrecruit.application.exception.ApiException;
import com.smartrecruit.application.security.InternalIdentityVerifier;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;

import java.time.Clock;
import java.time.Duration;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

/**
 * {@code POST /api/v1/ai/matching/score} of ai-service (AI-MATCH-04); the CV id is the candidate id.
 * AI-MATCH-05: the profile skills with a declared level go along ({@code candidateSkills}).
 * AI-MATCH-06: so do the profile languages, with or without a level ({@code candidateLanguages}).
 */
@Component
public class AiMatchingClient {

    private final RestClient client;

    public AiMatchingClient(ServiceEndpointsProperties endpoints, InternalIdentityVerifier signer, Clock clock) {
        this.client = ServiceRestClients.create(endpoints.aiServiceUri(), signer, clock, Duration.ofSeconds(15));
    }

    private record SkillGap(List<String> missingSkills) {
    }

    /** Skills of the offer missing from the analysed CV (AI-REC-02); empty Optional when ai-service cannot tell. */
    public Optional<List<String>> missingSkills(UUID candidateId, UUID jobId) {
        try {
            return ServiceRestClients.find(client, SkillGap.class, "ai-service",
                    "/api/v1/ai/skill-gap/candidates/{candidateId}/jobs/{jobId}", candidateId, jobId).map(SkillGap::missingSkills);
        } catch (ApiException e) {
            return Optional.empty();
        }
    }

    /** @throws ApiException 503 if ai-service fails, times out or answers nothing */
    public MatchScoreDto score(UUID candidateId, UUID jobId, List<CandidateSkill> candidateSkills,
                               List<CandidateLanguage> candidateLanguages) {
        Map<String, Object> body = new HashMap<>();
        body.put("cvId", candidateId);
        body.put("jobId", jobId);
        if (!candidateSkills.isEmpty()) {
            body.put("candidateSkills", candidateSkills);
        }
        if (!candidateLanguages.isEmpty()) {
            body.put("candidateLanguages", candidateLanguages);
        }
        MatchScoreDto score;
        try {
            score = client.post().uri("/api/v1/ai/matching/score")
                    .body(body)
                    .retrieve().body(MatchScoreDto.class);
        } catch (RestClientException e) {
            throw new ApiException(HttpStatus.SERVICE_UNAVAILABLE, "ai-service indisponible");
        }
        if (score == null) {
            throw new ApiException(HttpStatus.SERVICE_UNAVAILABLE, "ai-service indisponible");
        }
        return score;
    }
}
