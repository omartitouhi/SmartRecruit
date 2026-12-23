package com.smartrecruit.user.application;

import com.smartrecruit.user.gdpr.GdprErasureProperties;
import com.smartrecruit.user.security.InternalIdentityVerifier;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;

import java.net.http.HttpClient;
import java.time.Duration;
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
        this.applicationService = RestClient.builder().baseUrl(properties.applicationServiceUri())
                .requestFactory(requestFactory).build();
        this.signer = signer;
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
