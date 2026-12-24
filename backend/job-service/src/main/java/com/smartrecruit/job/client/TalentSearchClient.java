package com.smartrecruit.job.client;

import com.smartrecruit.job.security.InternalIdentityVerifier;
import org.springframework.core.ParameterizedTypeReference;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;

import java.time.Clock;
import java.util.Collection;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * Candidates a company may find in the talent search of user-service ({@code /internal/v1/candidates/searchable}):
 * they opted in, and no anonymous offer hides them. Every method throws a RestClientException if user-service fails.
 */
@Component
public class TalentSearchClient {

    private final RestClient client;

    public TalentSearchClient(ServiceEndpointsProperties endpoints, InternalIdentityVerifier signer, Clock clock) {
        this.client = ServiceRestClients.create(endpoints.userServiceUri(), signer, clock);
    }

    public List<UUID> findable(UUID companyId) {
        List<UUID> ids = client.get().uri("/internal/v1/candidates/searchable?companyId={id}", companyId)
                .retrieve().body(new ParameterizedTypeReference<>() {
                });
        return ids == null ? List.of() : ids;
    }

    /** At most 100 ids; those the company may not find are left out. */
    public List<Map<String, Object>> profiles(UUID companyId, Collection<UUID> ids) {
        if (ids.isEmpty()) {
            return List.of();
        }
        List<Map<String, Object>> profiles = client.get()
                .uri(uri -> uri.path("/internal/v1/candidates/searchable/profiles").queryParam("companyId", companyId)
                        .queryParam("ids", ids.toArray()).build())
                .retrieve().body(new ParameterizedTypeReference<>() {
                });
        return profiles == null ? List.of() : profiles;
    }
}
