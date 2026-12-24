package com.smartrecruit.application.client;

import com.smartrecruit.application.security.InternalIdentityVerifier;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;

import java.time.Clock;
import java.time.Duration;
import java.util.Optional;
import java.util.UUID;

/** {@code GET /internal/v1/candidates/{id}/name} of user-service. */
@Component
public class CandidateNamesClient {

    public record CandidateName(String firstName, String lastName) {
    }

    private final RestClient client;

    public CandidateNamesClient(ServiceEndpointsProperties endpoints, InternalIdentityVerifier signer, Clock clock) {
        this.client = ServiceRestClients.create(endpoints.userServiceUri(), signer, clock, Duration.ofSeconds(5));
    }

    /** @return empty for a deleted account; @throws com.smartrecruit.application.exception.ApiException 503 if user-service fails */
    public Optional<CandidateName> find(UUID candidateId) {
        return ServiceRestClients.find(client, CandidateName.class, "user-service", "/internal/v1/candidates/{id}/name", candidateId);
    }
}
