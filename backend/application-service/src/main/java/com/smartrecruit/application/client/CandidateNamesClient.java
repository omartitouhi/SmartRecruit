package com.smartrecruit.application.client;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.smartrecruit.application.security.InternalIdentityVerifier;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;

import java.time.Clock;
import java.time.Duration;
import java.util.Optional;
import java.util.UUID;

/** {@code GET /internal/v1/candidates/{id}/name} of user-service, and the public profile of a recruiter. */
@Component
public class CandidateNamesClient {

    @JsonIgnoreProperties(ignoreUnknown = true)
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

    /** @return empty for a recruiter without profile; @throws com.smartrecruit.application.exception.ApiException 503 if user-service fails */
    public Optional<CandidateName> findRecruiter(UUID recruiterId) {
        return ServiceRestClients.find(client, CandidateName.class, "user-service", "/api/v1/users/recruiters/{id}", recruiterId);
    }
}
