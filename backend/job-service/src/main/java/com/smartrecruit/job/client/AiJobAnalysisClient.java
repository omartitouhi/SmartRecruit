package com.smartrecruit.job.client;

import com.smartrecruit.job.model.JobSections;
import com.smartrecruit.job.security.InternalIdentityVerifier;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;

import java.time.Clock;
import java.util.UUID;

/**
 * {@code POST /api/v1/ai/job-analysis/analyze} of ai-service (AI-JOB-01): asks the AI to analyze an
 * offer so it can be matched against CVs. The result is kept by ai-service, job-service ignores it.
 * BE-JOB-17: the three sections are sent along with their concatenation ({@code description}).
 */
@Component
public class AiJobAnalysisClient {

    record AnalyzeRequest(UUID jobId, String title, String description, String missions, String profile,
                          String offer) {
    }

    private final RestClient client;

    public AiJobAnalysisClient(ServiceEndpointsProperties endpoints, InternalIdentityVerifier signer, Clock clock) {
        this.client = ServiceRestClients.create(endpoints.aiServiceUri(), signer, clock);
    }

    /** @throws org.springframework.web.client.RestClientException if ai-service fails or is unreachable */
    public void analyze(UUID jobId, String title, JobSections sections) {
        client.post()
                .uri("/api/v1/ai/job-analysis/analyze")
                .body(new AnalyzeRequest(jobId, title, sections.description(), sections.missions(),
                        sections.profile(), sections.offer()))
                .retrieve()
                .toBodilessEntity();
    }
}
