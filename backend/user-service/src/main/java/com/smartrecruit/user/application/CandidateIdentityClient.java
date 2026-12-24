package com.smartrecruit.user.application;

import com.smartrecruit.user.exception.ApiException;
import com.smartrecruit.user.gdpr.GdprErasureProperties;
import com.smartrecruit.user.security.InternalIdentityVerifier;
import com.smartrecruit.user.tracing.TraceFilter;
import lombok.extern.slf4j.Slf4j;
import org.springframework.core.ParameterizedTypeReference;
import org.springframework.http.HttpStatus;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;

import java.net.http.HttpClient;
import java.time.Duration;
import java.util.Set;
import java.util.UUID;

/** Asks application-service whether a candidate applied to a company under anonymous hiring (BE-APP-09). */
@Slf4j
@Component
public class CandidateIdentityClient {

    private record IdentityVisibility(boolean hidden) {
    }

    private final RestClient applicationService;
    private final InternalIdentityVerifier signer;

    public CandidateIdentityClient(GdprErasureProperties properties, InternalIdentityVerifier signer) {
        HttpClient httpClient = HttpClient.newBuilder().version(HttpClient.Version.HTTP_1_1)
                .connectTimeout(Duration.ofSeconds(3)).build();
        JdkClientHttpRequestFactory requestFactory = new JdkClientHttpRequestFactory(httpClient);
        requestFactory.setReadTimeout(Duration.ofSeconds(5));
        this.applicationService = TraceFilter.restClient().baseUrl(properties.applicationServiceUri())
                .requestFactory(requestFactory).build();
        this.signer = signer;
    }

    /** The candidates to leave out of the talent search. @throws ApiException 503 without an answer: nobody may be shown by mistake */
    public Set<UUID> hiddenFrom(UUID companyId) {
        try {
            Set<UUID> hidden = applicationService.get()
                    .uri("/internal/v1/applications/hidden-candidates?companyId={company}", companyId)
                    .headers(signer::addServiceIdentity)
                    .retrieve()
                    .body(new ParameterizedTypeReference<>() {
                    });
            if (hidden != null) {
                return hidden;
            }
        } catch (RestClientException e) {
            log.warn("CVthèque indisponible : application-service ne répond pas ({})", e.getClass().getSimpleName());
        }
        throw new ApiException(HttpStatus.SERVICE_UNAVAILABLE, "La CVthèque est momentanément indisponible");
    }

    /** Hidden too when application-service does not answer: nothing says the identity may be shown. */
    public boolean hiddenFrom(UUID companyId, UUID candidateId) {
        try {
            IdentityVisibility identity = applicationService.get()
                    .uri("/internal/v1/applications/identity?candidateId={candidate}&companyId={company}", candidateId, companyId)
                    .headers(signer::addServiceIdentity)
                    .retrieve()
                    .body(IdentityVisibility.class);
            return identity == null || identity.hidden();
        } catch (RuntimeException e) {
            log.warn("Identité du candidat {} masquée : application-service indisponible ({})", candidateId,
                    e.getClass().getSimpleName());
            return true;
        }
    }
}
