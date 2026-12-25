package com.smartrecruit.application.client;

import com.smartrecruit.application.security.InternalIdentityVerifier;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;

import java.time.Clock;
import java.time.Duration;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

/** {@code GET /internal/v1/companies/by-member/{accountId}} and {@code /{id}/members} of user-service. */
@Component
public class CompanyDirectoryClient {

    /** {@code role}: OWNER or MEMBER (BE-COMP-05). */
    public record CompanySummary(UUID id, String name, String logoUrl, String role) {

        public CompanySummary(UUID id, String name, String logoUrl) {
            this(id, name, logoUrl, null);
        }

        public boolean isOwner() {
            return !"MEMBER".equals(role);
        }
    }

    private final RestClient client;

    public CompanyDirectoryClient(ServiceEndpointsProperties endpoints, InternalIdentityVerifier signer, Clock clock) {
        this.client = ServiceRestClients.create(endpoints.userServiceUri(), signer, clock, Duration.ofSeconds(10));
    }

    /** @return the recruiter's company, empty if they have none; @throws com.smartrecruit.application.exception.ApiException 503 if user-service fails */
    public Optional<CompanySummary> findByMember(UUID accountId) {
        return ServiceRestClients.find(client, CompanySummary.class, "user-service",
                "/internal/v1/companies/by-member/{accountId}", accountId);
    }

    /** Recruiter accounts of a company (BE-INT-02), empty if unknown; @throws ApiException 503 if user-service fails */
    public List<UUID> members(UUID companyId) {
        return ServiceRestClients.find(client, UUID[].class, "user-service", "/internal/v1/companies/{id}/members", companyId)
                .map(List::of).orElse(List.of());
    }

    /** Those of {@link #members} who own the company; @throws ApiException 503 if user-service fails */
    public List<UUID> owners(UUID companyId) {
        return ServiceRestClients.find(client, UUID[].class, "user-service", "/internal/v1/companies/{id}/owners", companyId)
                .map(List::of).orElse(List.of());
    }
}
