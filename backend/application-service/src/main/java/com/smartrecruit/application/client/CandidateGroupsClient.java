package com.smartrecruit.application.client;

import com.smartrecruit.application.exception.ApiException;
import com.smartrecruit.application.security.InternalIdentityVerifier;
import org.springframework.core.ParameterizedTypeReference;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;

import java.time.Clock;
import java.time.Duration;
import java.util.Collection;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/** {@code POST /internal/v1/candidates/groups} of user-service (BE-FAIR-02). */
@Component
public class CandidateGroupsClient {

    /** Accepted by user-service in one request. */
    static final int BATCH = 1000;

    /** Bands a candidate belongs to; a field is null when their profile does not say. */
    public record CandidateGroup(String education, String location, String experience) {
    }

    private final RestClient client;

    public CandidateGroupsClient(ServiceEndpointsProperties endpoints, InternalIdentityVerifier signer, Clock clock) {
        this.client = ServiceRestClients.create(endpoints.userServiceUri(), signer, clock, Duration.ofSeconds(10));
    }

    /** Deleted accounts are absent; @throws ApiException 503 if user-service fails */
    public Map<UUID, CandidateGroup> find(Collection<UUID> candidateIds) {
        List<UUID> ids = candidateIds.stream().distinct().toList();
        Map<UUID, CandidateGroup> groups = new HashMap<>();
        for (int from = 0; from < ids.size(); from += BATCH) {
            try {
                Map<UUID, CandidateGroup> found = client.post().uri("/internal/v1/candidates/groups")
                        .body(ids.subList(from, Math.min(from + BATCH, ids.size())))
                        .retrieve().body(new ParameterizedTypeReference<>() {
                        });
                if (found != null) {
                    groups.putAll(found);
                }
            } catch (RestClientException e) {
                throw new ApiException(HttpStatus.SERVICE_UNAVAILABLE, "user-service indisponible");
            }
        }
        return groups;
    }
}
