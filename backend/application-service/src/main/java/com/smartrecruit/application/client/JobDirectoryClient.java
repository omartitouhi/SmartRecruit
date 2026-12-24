package com.smartrecruit.application.client;

import com.smartrecruit.application.security.InternalIdentityVerifier;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

/** {@code GET /internal/v1/jobs/{id}} of job-service. */
@Component
public class JobDirectoryClient {

    /** Screening question of an offer (BE-JOB-09); {@code expectedAnswer} null when every answer is fine. */
    public record ScreeningQuestion(UUID id, String text, String type, List<String> options, boolean required,
                                    String expectedAnswer) {
    }

    /** {@code applicationDeadline}: last day to apply, null when none (EXT-JOB-01); {@code anonymous}: BE-APP-09. */
    public record JobSummary(UUID id, UUID companyId, String title, String status, Instant updatedAt,
                             LocalDate applicationDeadline, Boolean anonymous, UUID contactRecruiterId,
                             List<ScreeningQuestion> screeningQuestions) {

        public JobSummary {
            screeningQuestions = screeningQuestions == null ? List.of() : screeningQuestions;
        }
    }

    private final RestClient client;

    public JobDirectoryClient(ServiceEndpointsProperties endpoints, InternalIdentityVerifier signer, Clock clock) {
        this.client = ServiceRestClients.create(endpoints.jobServiceUri(), signer, clock, Duration.ofSeconds(10));
    }

    /** @throws com.smartrecruit.application.exception.ApiException 503 if job-service fails */
    public Optional<JobSummary> find(UUID jobId) {
        return ServiceRestClients.find(client, JobSummary.class, "job-service", "/internal/v1/jobs/{id}", jobId);
    }
}
