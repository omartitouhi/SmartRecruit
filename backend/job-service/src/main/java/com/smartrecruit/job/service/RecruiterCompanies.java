package com.smartrecruit.job.service;

import com.smartrecruit.job.client.CompanyDirectoryClient;
import com.smartrecruit.job.client.CompanyDirectoryClient.CompanySite;
import com.smartrecruit.job.client.CompanyDirectoryClient.CompanySummary;
import com.smartrecruit.job.exception.ApiException;
import com.smartrecruit.job.exception.RequestValidationException;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClientException;

import java.util.Collection;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;

/**
 * Resolves the company of a recruiter account through user-service, the only owner of that link.
 * Authorization decisions depend on it, so an unreachable user-service is a 503, not a silent default.
 */
@Slf4j
@Component
@RequiredArgsConstructor
public class RecruiterCompanies {

    private final CompanyDirectoryClient companyClient;

    public Optional<UUID> companyIdOf(UUID accountId) {
        try {
            return companyClient.companyOf(accountId).map(CompanySummary::id);
        } catch (RestClientException e) {
            throw unavailable(e);
        }
    }

    /** The company with the role of the recruiter in it; same errors as {@link #requireCompanyId}. */
    public CompanySummary requireMembership(UUID accountId) {
        try {
            return companyClient.companyOf(accountId).orElseThrow(RecruiterCompanies::noCompany);
        } catch (RestClientException e) {
            throw unavailable(e);
        }
    }

    /** Those of {@code companyIds} with the premium plan (BE-SUB-01). */
    public Set<UUID> premiumAmong(Collection<UUID> companyIds) {
        try {
            return companyClient.summariesOf(companyIds).stream().filter(CompanySummary::isPremium).map(CompanySummary::id)
                    .collect(Collectors.toSet());
        } catch (RestClientException e) {
            throw unavailable(e);
        }
    }

    /** BE-JOB-16: 400 on {@code contactRecruiterId} when the account is not a member of the company. */
    public void requireContact(UUID companyId, UUID contactId) {
        try {
            if (!companyClient.membersOf(companyId).contains(contactId)) {
                throw new RequestValidationException(
                        Map.of("contactRecruiterId", "Le référent doit être membre de votre entreprise"));
            }
        } catch (RestClientException e) {
            throw unavailable(e);
        }
    }

    /** Location given by a site of the company (BE-COMP-13): 400 on {@code siteId} when it is not one of its sites. */
    public String locationOfSite(UUID companyId, UUID siteId) {
        try {
            return companyClient.siteOf(companyId, siteId).map(CompanySite::location)
                    .orElseThrow(() -> new RequestValidationException(
                            Map.of("siteId", "Ce site n'appartient pas à votre entreprise")));
        } catch (RestClientException e) {
            throw unavailable(e);
        }
    }

    private static ApiException unavailable(RestClientException e) {
        log.warn("user-service indisponible pour l'entreprise d'un recruteur : {}", e.getMessage());
        return new ApiException(HttpStatus.SERVICE_UNAVAILABLE,
                "Le service entreprises est temporairement indisponible, réessayez plus tard");
    }

    /** @throws ApiException 403 if the recruiter has not created or joined a company yet */
    public UUID requireCompanyId(UUID accountId) {
        return companyIdOf(accountId).orElseThrow(RecruiterCompanies::noCompany);
    }

    private static ApiException noCompany() {
        return new ApiException(HttpStatus.FORBIDDEN, "Rattachez-vous d'abord à une entreprise pour gérer des offres");
    }
}
