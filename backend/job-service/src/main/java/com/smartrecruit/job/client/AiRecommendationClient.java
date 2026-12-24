package com.smartrecruit.job.client;

import com.smartrecruit.job.security.InternalIdentityVerifier;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;

import java.time.Clock;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * {@code POST /api/v1/ai/recommendation/candidates/{id}/jobs} of ai-service (AI-REC-01, AI-REC-05),
 * contract in {@code DATA_MODEL.md} §4.7: the candidate preferences go in the body, each recommendation
 * comes back with its {@code preferenceNotes}.
 */
@Component
public class AiRecommendationClient {

    public record AiRecommendation(UUID jobId, double score, List<String> preferenceNotes) {

        public List<String> notes() {
            return preferenceNotes == null ? List.of() : preferenceNotes;
        }
    }

    public record AiRecommendations(List<AiRecommendation> recommendations) {
    }

    private final RestClient client;

    public AiRecommendationClient(ServiceEndpointsProperties endpoints, InternalIdentityVerifier signer, Clock clock) {
        this.client = ServiceRestClients.create(endpoints.aiServiceUri(), signer, clock);
    }

    /**
     * @param preferences the candidate preferences from user-service, or null when unknown
     * @throws org.springframework.web.client.RestClientException if ai-service fails or is unreachable
     */
    public List<AiRecommendation> recommendJobs(UUID candidateId, Map<String, Object> preferences) {
        Map<String, Object> body = new HashMap<>();
        body.put("preferences", preferences);
        AiRecommendations response = client.post()
                .uri("/api/v1/ai/recommendation/candidates/{id}/jobs", candidateId)
                .body(body)
                .retrieve()
                .body(AiRecommendations.class);
        return response == null || response.recommendations() == null ? List.of() : response.recommendations();
    }

    /** {@code POST /api/v1/ai/recommendation/candidates} (AI-REC-04, {@code DATA_MODEL.md} §4.8). */
    public record AiCandidate(UUID candidateId, double score, List<String> matchedSkills, String explanation) {
    }

    record AiCandidates(List<AiCandidate> recommendations) {
    }

    /**
     * The best candidates for an offer; those without an analysed CV are left out.
     *
     * @throws org.springframework.web.client.HttpClientErrorException.NotFound if the offer was never analysed
     * @throws org.springframework.web.client.RestClientException               if ai-service fails or is unreachable
     */
    public List<AiCandidate> recommendCandidates(UUID jobId, List<UUID> candidateIds) {
        AiCandidates response = client.post().uri("/api/v1/ai/recommendation/candidates")
                .body(Map.of("jobId", jobId, "candidateIds", candidateIds))
                .retrieve().body(AiCandidates.class);
        return response == null || response.recommendations() == null ? List.of() : response.recommendations();
    }
}
