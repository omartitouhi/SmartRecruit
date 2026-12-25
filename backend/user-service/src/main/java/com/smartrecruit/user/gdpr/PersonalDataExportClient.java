package com.smartrecruit.user.gdpr;

import com.smartrecruit.user.security.InternalIdentityVerifier;
import com.smartrecruit.user.tracing.TraceFilter;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;
import tools.jackson.databind.JsonNode;

import java.net.http.HttpClient;
import java.time.Duration;
import java.util.UUID;

/**
 * Reads the personal data of a candidate held by the other services, for the export of BE-USER-05. Same
 * services and signed {@code SERVICE} identity as {@link ErasureClient}; shorter timeouts because the candidate
 * waits for the answer. Any non-2xx answer or I/O failure throws a {@link org.springframework.web.client.RestClientException}.
 */
@Component
public class PersonalDataExportClient {

    private final RestClient authService;
    private final RestClient aiService;
    private final RestClient jobService;
    private final RestClient applicationService;
    private final RestClient dashboardService;
    private final InternalIdentityVerifier signer;

    public PersonalDataExportClient(GdprErasureProperties properties, InternalIdentityVerifier signer) {
        HttpClient httpClient = HttpClient.newBuilder().version(HttpClient.Version.HTTP_1_1)
                .connectTimeout(Duration.ofSeconds(3)).build();
        JdkClientHttpRequestFactory requestFactory = new JdkClientHttpRequestFactory(httpClient);
        requestFactory.setReadTimeout(Duration.ofSeconds(5));
        this.authService = TraceFilter.restClient().baseUrl(properties.authServiceUri()).requestFactory(requestFactory).build();
        this.aiService = TraceFilter.restClient().baseUrl(properties.aiServiceUri()).requestFactory(requestFactory).build();
        this.jobService = TraceFilter.restClient().baseUrl(properties.jobServiceUri()).requestFactory(requestFactory).build();
        this.applicationService = TraceFilter.restClient().baseUrl(properties.applicationServiceUri())
                .requestFactory(requestFactory).build();
        this.dashboardService = TraceFilter.restClient().baseUrl(properties.dashboardServiceUri())
                .requestFactory(requestFactory).build();
        this.signer = signer;
    }

    /** {@code AccountResponse} of auth-service. */
    public JsonNode account(UUID accountId) {
        return get(authService, "/internal/v1/accounts/{id}", accountId);
    }

    /** {@code {parsedCv, parsedAt, practiceReports}} of ai-service (analysed CV, never the file; saved interview practice reports). */
    public JsonNode aiData(UUID candidateId) {
        return get(aiService, "/api/v1/ai/candidates/{id}/data", candidateId);
    }

    /** {@code {savedJobs, skillBadges, alerts, technicalTests}} of job-service. */
    public JsonNode jobData(UUID candidateId) {
        return get(jobService, "/internal/v1/candidates/{id}/export", candidateId);
    }

    /** {@code {applications, messages, interviews, notifications}} of application-service. */
    public JsonNode applicationData(UUID candidateId) {
        return get(applicationService, "/internal/v1/candidates/{id}/export", candidateId);
    }

    /** {@code {supportRequests}} of dashboard-service. */
    public JsonNode supportData(UUID candidateId) {
        return get(dashboardService, "/internal/v1/candidates/{id}/export", candidateId);
    }

    private JsonNode get(RestClient client, String path, UUID id) {
        return client.get()
                .uri(path, id)
                .headers(signer::addServiceIdentity)
                .retrieve()
                .body(JsonNode.class);
    }
}
