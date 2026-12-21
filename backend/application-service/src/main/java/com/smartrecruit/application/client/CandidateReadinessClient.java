package com.smartrecruit.application.client;

import com.smartrecruit.application.security.InternalIdentityVerifier;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

/** {@code GET /internal/v1/candidates/{id}/readiness} of user-service. */
@Component
public class CandidateReadinessClient {

    /** {@code skills}: the profile skills with their declared level (BE-USER-10), for the weighted score;
     *  {@code languages}: the spoken languages with their CEFR level (BE-USER-11), for its languages criterion. */
    public record Readiness(boolean profileComplete, boolean hasCv, String cvAnalysisStatus, Instant cvParsedAt,
                            List<CandidateSkill> skills, List<CandidateLanguage> languages) {

        public List<CandidateSkill> skillsOrEmpty() {
            return skills == null ? List.of() : skills;
        }

        public List<CandidateLanguage> languagesOrEmpty() {
            return languages == null ? List.of() : languages;
        }
    }

    /** A profile skill; {@code level} BEGINNER..EXPERT or null ("à confirmer"). */
    public record CandidateSkill(String name, String level, Integer years) {
    }

    /** A spoken language; {@code level} A1..C2, NATIVE or null ("à confirmer"). */
    public record CandidateLanguage(String language, String level) {
    }

    private final RestClient client;

    public CandidateReadinessClient(ServiceEndpointsProperties endpoints, InternalIdentityVerifier signer, Clock clock) {
        this.client = ServiceRestClients.create(endpoints.userServiceUri(), signer, clock, Duration.ofSeconds(10));
    }

    /** @return empty when the candidate has no profile; @throws com.smartrecruit.application.exception.ApiException 503 if user-service fails */
    public Optional<Readiness> find(UUID candidateId) {
        return ServiceRestClients.find(client, Readiness.class, "user-service",
                "/internal/v1/candidates/{id}/readiness", candidateId);
    }
}
