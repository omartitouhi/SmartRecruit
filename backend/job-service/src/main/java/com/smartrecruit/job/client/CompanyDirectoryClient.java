package com.smartrecruit.job.client;

import com.smartrecruit.job.security.InternalIdentityVerifier;
import org.springframework.core.ParameterizedTypeReference;
import org.springframework.stereotype.Component;
import org.springframework.web.client.HttpClientErrorException;
import org.springframework.web.client.RestClient;

import java.time.Clock;
import java.util.Collection;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;

/**
 * Company data from user-service: names by id ({@code GET /internal/v1/companies?ids=...}), the
 * company of a recruiter ({@code GET /internal/v1/companies/by-member/{accountId}}) and the companies
 * offering a benefit ({@code GET /internal/v1/companies/by-benefit?benefit=...}).
 */
@Component
public class CompanyDirectoryClient {

    /**
     * {@code role} (OWNER or MEMBER, BE-COMP-05) and {@code jobApprovalRequired} (BE-JOB-15) only come with the
     * company of a recruiter; {@code slug} (address of the career site) and {@code website} only with a batch.
     */
    public record CompanySummary(UUID id, String name, String logoUrl, String role, Boolean jobApprovalRequired,
                                 String plan, String slug, String website) {

        public CompanySummary(UUID id, String name, String logoUrl) {
            this(id, name, logoUrl, null, null, null, null, null);
        }

        /** BE-SUB-01. */
        public boolean isPremium() {
            return "PREMIUM".equals(plan);
        }

        public boolean isOwner() {
            return !"MEMBER".equals(role);
        }

        /** The offers of this recruiter wait for an owner before they are published. */
        public boolean needsApproval() {
            return Boolean.TRUE.equals(jobApprovalRequired) && !isOwner();
        }
    }

    /** Site of a company (BE-COMP-13). */
    public record CompanySite(UUID id, String name, String address, String city) {

        /** Location of the offers of this site. */
        public String location() {
            return address + ", " + city;
        }
    }

    private final RestClient client;

    public CompanyDirectoryClient(ServiceEndpointsProperties endpoints, InternalIdentityVerifier signer, Clock clock) {
        this.client = ServiceRestClients.create(endpoints.userServiceUri(), signer, clock);
    }

    /**
     * @return company name by id; unknown ids are absent
     * @throws org.springframework.web.client.RestClientException if user-service fails or is unreachable
     */
    public Map<UUID, String> namesOf(Collection<UUID> companyIds) {
        return summariesOf(companyIds).stream()
                .filter(company -> company.name() != null)
                .collect(Collectors.toMap(CompanySummary::id, CompanySummary::name, (first, second) -> first));
    }

    /** Name, logo and plan; unknown ids are absent. @throws org.springframework.web.client.RestClientException if user-service fails */
    public List<CompanySummary> summariesOf(Collection<UUID> companyIds) {
        if (companyIds.isEmpty()) {
            return List.of();
        }
        List<CompanySummary> companies = client.get()
                .uri(uri -> uri.path("/internal/v1/companies").queryParam("ids", companyIds.toArray()).build())
                .retrieve()
                .body(new ParameterizedTypeReference<>() {
                });
        return companies == null ? List.of() : companies;
    }

    /**
     * BE-JOB-23: companies offering a benefit, whose offers without benefits of their own inherit it.
     *
     * @throws org.springframework.web.client.RestClientException if user-service fails or is unreachable
     */
    public Set<UUID> offeringBenefit(String benefit) {
        Set<UUID> ids = client.get()
                .uri(uri -> uri.path("/internal/v1/companies/by-benefit").queryParam("benefit", "{benefit}").build(benefit))
                .retrieve()
                .body(new ParameterizedTypeReference<>() {
                });
        return ids == null ? Set.of() : ids;
    }

    /**
     * @return the site, empty when the company has no such site (404)
     * @throws org.springframework.web.client.RestClientException if user-service fails or is unreachable
     */
    public Optional<CompanySite> siteOf(UUID companyId, UUID siteId) {
        try {
            return Optional.ofNullable(client.get()
                    .uri("/internal/v1/companies/{companyId}/sites/{siteId}", companyId, siteId)
                    .retrieve()
                    .body(CompanySite.class));
        } catch (HttpClientErrorException.NotFound e) {
            return Optional.empty();
        }
    }

    /** Recruiter accounts of a company; @throws org.springframework.web.client.RestClientException if user-service fails */
    public List<UUID> membersOf(UUID companyId) {
        return accounts("/internal/v1/companies/{companyId}/members", companyId);
    }

    /** Owners of a company (BE-COMP-05); @throws org.springframework.web.client.RestClientException if user-service fails */
    public List<UUID> ownersOf(UUID companyId) {
        return accounts("/internal/v1/companies/{companyId}/owners", companyId);
    }

    private List<UUID> accounts(String uri, UUID companyId) {
        List<UUID> ids = client.get().uri(uri, companyId).retrieve().body(new ParameterizedTypeReference<>() {
        });
        return ids == null ? List.of() : ids;
    }

    /**
     * @return the company the account belongs to, empty if it has none (404)
     * @throws org.springframework.web.client.RestClientException if user-service fails or is unreachable
     */
    public Optional<CompanySummary> companyOf(UUID accountId) {
        try {
            return Optional.ofNullable(client.get()
                    .uri("/internal/v1/companies/by-member/{accountId}", accountId)
                    .retrieve()
                    .body(CompanySummary.class));
        } catch (HttpClientErrorException.NotFound e) {
            return Optional.empty();
        }
    }
}
