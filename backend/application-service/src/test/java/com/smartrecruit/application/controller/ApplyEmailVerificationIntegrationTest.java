package com.smartrecruit.application.controller;

import com.smartrecruit.application.support.ApiTestSupport;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;

import java.time.Instant;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.containsString;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** BE-AUTH-08: a candidate must have verified their email to apply. */
class ApplyEmailVerificationIntegrationTest extends ApiTestSupport {

    private final UUID candidateId = UUID.randomUUID();
    private final UUID jobId = UUID.randomUUID();

    @Test
    void unverifiedCandidateGets403AndNothingIsStored() throws Exception {
        mockMvc.perform(as(post("/api/v1/applications"), candidateId, "CANDIDATE", false)
                        .contentType(MediaType.APPLICATION_JSON).content("{\"jobId\":\"%s\"}".formatted(jobId)))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.message").value(containsString("confirmer votre adresse e-mail")));
        assertThat(applications.count()).isZero();
    }

    @Test
    void verifiedCandidateApplies() throws Exception {
        stubJob(jobId, UUID.randomUUID(), "PUBLISHED", Instant.parse("2026-01-01T10:00:00Z"));
        stubReadiness(candidateId, true, true, null);

        mockMvc.perform(as(post("/api/v1/applications"), candidateId, "CANDIDATE", true)
                        .contentType(MediaType.APPLICATION_JSON).content("{\"jobId\":\"%s\"}".formatted(jobId)))
                .andExpect(status().isCreated());
    }
}
