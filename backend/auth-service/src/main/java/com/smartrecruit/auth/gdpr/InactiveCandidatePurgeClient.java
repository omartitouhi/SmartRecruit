package com.smartrecruit.auth.gdpr;

import com.smartrecruit.auth.security.InternalIdentityVerifier;
import com.smartrecruit.auth.tracing.TraceFilter;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;

import java.net.http.HttpClient;
import java.time.Duration;
import java.util.UUID;

/**
 * Asks user-service to apply the right-to-be-forgotten erasure (BE-USER-04, propagated by BE-SEC-02) to a
 * candidate purged for inactivity (BE-SEC-06). Signed {@code SERVICE} identity; any non-2xx answer throws.
 */
@Component
public class InactiveCandidatePurgeClient {

    private final RestClient userService;
    private final InternalIdentityVerifier signer;

    public InactiveCandidatePurgeClient(GdprRetentionProperties properties, InternalIdentityVerifier signer) {
        HttpClient httpClient = HttpClient.newBuilder().version(HttpClient.Version.HTTP_1_1)
                .connectTimeout(Duration.ofSeconds(5)).build();
        JdkClientHttpRequestFactory requestFactory = new JdkClientHttpRequestFactory(httpClient);
        requestFactory.setReadTimeout(Duration.ofSeconds(10));
        this.userService = TraceFilter.restClient().baseUrl(properties.userServiceUri()).requestFactory(requestFactory).build();
        this.signer = signer;
    }

    public void purge(UUID candidateId) {
        userService.post()
                .uri("/internal/v1/candidates/{id}/inactivity-purge", candidateId)
                .headers(signer::addServiceIdentity)
                .retrieve()
                .toBodilessEntity();
    }
}
