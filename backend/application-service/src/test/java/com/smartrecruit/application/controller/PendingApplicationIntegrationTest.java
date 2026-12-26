package com.smartrecruit.application.controller;

import com.smartrecruit.application.model.Application;
import com.smartrecruit.application.model.ApplicationSource;
import com.smartrecruit.application.repository.PendingApplicationRepository;
import com.smartrecruit.application.support.ApiTestSupport;
import com.smartrecruit.application.support.FakeServices;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.ResultActions;

import java.time.Instant;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.hasSize;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** BE-APP-11 — an application made before the email is verified. */
class PendingApplicationIntegrationTest extends ApiTestSupport {

    private final UUID service = new UUID(0, 0);
    private final UUID candidateId = UUID.randomUUID();
    private final UUID companyId = UUID.randomUUID();
    private final UUID jobId = UUID.randomUUID();

    @Autowired
    private PendingApplicationRepository pending;

    @BeforeEach
    void openOffer() {
        pending.deleteAll();
        stubJob(jobId, companyId, "PUBLISHED", Instant.parse("2026-01-01T10:00:00Z"));
        stubReadiness(candidateId, true, true, null);
    }

    private ResultActions wait(boolean verified, String letter) throws Exception {
        return mockMvc.perform(as(post("/api/v1/applications/pending"), candidateId, "CANDIDATE", verified)
                .contentType(MediaType.APPLICATION_JSON).content("{\"jobId\":\"%s\",\"coverLetter\":\"%s\",\"source\":\"CAREER_SITE\"}".formatted(jobId, letter)));
    }

    private void emailVerified() throws Exception {
        call(post("/internal/v1/candidates/" + candidateId + "/pending-applications/submission"), service, "SERVICE", null)
                .andExpect(status().isNoContent());
    }

    @Test
    void waitsThenIsSentOnceTheEmailIsVerified() throws Exception {
        wait(false, "Première").andExpect(status().isAccepted()).andExpect(jsonPath("$.jobId").value(jobId.toString()));
        wait(false, "Ma lettre").andExpect(status().isAccepted());
        assertThat(applications.count()).isZero();
        mockMvc.perform(as(get("/api/v1/applications/pending"), candidateId, "CANDIDATE", false)).andExpect(jsonPath("$", hasSize(1)));

        emailVerified();
        emailVerified();
        Application sent = applications.findAll().getFirst();
        assertThat(applications.count()).isEqualTo(1);
        assertThat(sent.getCandidateId()).isEqualTo(candidateId);
        assertThat(sent.getCoverLetter()).isEqualTo("Ma lettre");
        assertThat(sent.getSource()).isEqualTo(ApplicationSource.CAREER_SITE);
        assertThat(pending.count()).isZero();
    }

    @Test
    void openingTheApplicationsSendsWhatWasLeft() throws Exception {
        wait(false, "").andExpect(status().isAccepted());
        mockMvc.perform(as(get("/api/v1/applications/me"), candidateId, "CANDIDATE", false)).andExpect(jsonPath("$", hasSize(0)));
        mockMvc.perform(as(get("/api/v1/applications/me"), candidateId, "CANDIDATE", true)).andExpect(jsonPath("$", hasSize(1)));
    }

    @Test
    void anOfferClosedInTheMeantimeIsExplained() throws Exception {
        wait(false, "").andExpect(status().isAccepted());
        stubJob(jobId, companyId, "CLOSED", Instant.now());
        emailVerified();
        assertThat(applications.count()).isZero();
        assertThat(pending.count()).isZero();
        assertThat(notifications.findAll()).singleElement()
                .satisfies(notification -> assertThat(notification.getMessage()).contains("n'accepte pas de candidatures"));
    }

    @Test
    void aFailureKeepsTheApplicationForLater() throws Exception {
        wait(false, "").andExpect(status().isAccepted());
        FakeServices.on("GET /internal/v1/jobs/" + jobId, 500, "");
        emailVerified();
        assertThat(pending.count()).isEqualTo(1);
        openOfferAgain();
        emailVerified();
        assertThat(applications.count()).isEqualTo(1);
    }

    private void openOfferAgain() {
        stubJob(jobId, companyId, "PUBLISHED", Instant.parse("2026-01-01T10:00:00Z"));
    }

    @Test
    void hasTheChecksOfAnApplication() throws Exception {
        wait(true, "").andExpect(status().isConflict());
        stubReadiness(candidateId, true, false, null);
        wait(false, "").andExpect(status().isUnprocessableContent());
        stubJob(jobId, companyId, "CLOSED", Instant.now());
        wait(false, "").andExpect(status().isConflict());
        assertThat(pending.count()).isZero();
        call(post("/internal/v1/candidates/" + candidateId + "/pending-applications/submission"), candidateId, "CANDIDATE", null)
                .andExpect(status().isForbidden());
    }

    @Test
    void isExportedAndErasedWithTheCandidate() throws Exception {
        wait(false, "Ma lettre").andExpect(status().isAccepted());
        call(get("/internal/v1/candidates/" + candidateId + "/export"), service, "SERVICE", null)
                .andExpect(jsonPath("$.pendingApplications[0].coverLetter").value("Ma lettre"));
        call(delete("/internal/v1/candidates/" + candidateId + "/data"), service, "SERVICE", null).andExpect(status().isNoContent());
        assertThat(pending.count()).isZero();
    }
}
