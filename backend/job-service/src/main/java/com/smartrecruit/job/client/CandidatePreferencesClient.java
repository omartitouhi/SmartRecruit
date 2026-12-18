package com.smartrecruit.job.client;

import com.smartrecruit.job.security.InternalIdentityVerifier;
import org.springframework.core.ParameterizedTypeReference;
import org.springframework.stereotype.Component;
import org.springframework.web.client.HttpClientErrorException;
import org.springframework.web.client.RestClient;

import java.time.Clock;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

/**
 * {@code GET /internal/v1/candidates/{id}/preferences} of user-service (BE-USER-13): what the candidate
 * is looking for, forwarded as is to ai-service for the recommendations (AI-REC-05).
 */
@Component
public class CandidatePreferencesClient {

    private final RestClient client;

    public CandidatePreferencesClient(ServiceEndpointsProperties endpoints, InternalIdentityVerifier signer, Clock clock) {
        this.client = ServiceRestClients.create(endpoints.userServiceUri(), signer, clock);
    }

    /**
     * @return the preferences, empty when the candidate has no profile
     * @throws org.springframework.web.client.RestClientException if user-service fails or is unreachable
     */
    public Optional<Map<String, Object>> find(UUID candidateId) {
        try {
            return Optional.ofNullable(client.get()
                    .uri("/internal/v1/candidates/{id}/preferences", candidateId)
                    .retrieve()
                    .body(new ParameterizedTypeReference<Map<String, Object>>() {
                    }));
        } catch (HttpClientErrorException.NotFound e) {
            return Optional.empty();
        }
    }
}
