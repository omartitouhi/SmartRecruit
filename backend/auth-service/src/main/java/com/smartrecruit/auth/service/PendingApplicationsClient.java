package com.smartrecruit.auth.service;

import com.smartrecruit.auth.security.InternalIdentityVerifier;
import com.smartrecruit.auth.tracing.TraceFilter;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;

import java.net.http.HttpClient;
import java.time.Duration;
import java.util.UUID;

/**
 * BE-APP-11: asks application-service to send the applications that waited for the email of a candidate. Best effort: it
 * also sends them when the candidate opens their applications.
 */
@Slf4j
@Component
public class PendingApplicationsClient {

    private final RestClient applicationService;
    private final InternalIdentityVerifier signer;

    public PendingApplicationsClient(@Value("${services.application-service-uri}") String uri, InternalIdentityVerifier signer) {
        JdkClientHttpRequestFactory requestFactory = new JdkClientHttpRequestFactory(HttpClient.newBuilder()
                .version(HttpClient.Version.HTTP_1_1).connectTimeout(Duration.ofSeconds(3)).build());
        requestFactory.setReadTimeout(Duration.ofSeconds(10));
        this.applicationService = TraceFilter.restClient().baseUrl(uri).requestFactory(requestFactory).build();
        this.signer = signer;
    }

    public void submit(UUID candidateId) {
        try {
            applicationService.post().uri("/internal/v1/candidates/{id}/pending-applications/submission", candidateId)
                    .headers(signer::addServiceIdentity).retrieve().toBodilessEntity();
        } catch (RestClientException e) {
            log.warn("Candidatures en attente du compte {} non envoyées : {}", candidateId, e.getMessage());
        }
    }
}
