package com.smartrecruit.job.controller;

import com.smartrecruit.job.model.JobStatus;
import com.smartrecruit.job.repository.JobAlertRepository;
import com.smartrecruit.job.repository.JobReportRepository;
import com.smartrecruit.job.repository.TestAttemptRepository;
import com.smartrecruit.job.model.JobAlert;
import com.smartrecruit.job.model.TestAttempt;
import com.smartrecruit.job.support.JobApiTest;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.ResultActions;

import java.time.Instant;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.contains;
import static org.hamcrest.Matchers.empty;
import static org.hamcrest.Matchers.not;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.nullValue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** Reports of suspicious offers (BE-ADMIN-04), and the erasure and export of what a candidate left (BE-SEC-02, BE-USER-05). */
class JobReportIntegrationTest extends JobApiTest {

    @Autowired
    private JobReportRepository reports;
    @Autowired
    private JobAlertRepository alerts;
    @Autowired
    private TestAttemptRepository attempts;

    private final UUID service = new UUID(0, 0);
    private final UUID candidate = UUID.randomUUID();
    private final UUID other = UUID.randomUUID();
    private UUID jobId;

    @BeforeEach
    void publishedOffer() {
        reports.deleteAll();
        alerts.deleteAll();
        attempts.deleteAll();
        jobId = saveJob(UUID.randomUUID(), "Offre douteuse", JobStatus.PUBLISHED).getId();
    }

    private ResultActions report(UUID account, String role, UUID job, String body) throws Exception {
        return mockMvc.perform(post("/api/v1/jobs/" + job + "/reports").with(as(account, role))
                .contentType(MediaType.APPLICATION_JSON).content(body));
    }

    private ResultActions report(UUID account, UUID job, String body) throws Exception {
        return report(account, "CANDIDATE", job, body);
    }

    private ResultActions pending() throws Exception {
        return mockMvc.perform(get("/internal/v1/jobs/reports").with(as(service, "SERVICE"))).andExpect(status().isOk());
    }

    private ResultActions dismiss(UUID job) throws Exception {
        return mockMvc.perform(post("/internal/v1/jobs/" + job + "/reports/dismissal").with(as(service, "SERVICE")));
    }

    @Test
    void theMostReportedOffersComeFirstWithoutNamingTheReporters() throws Exception {
        UUID single = saveJob(UUID.randomUUID(), "Autre offre", JobStatus.PUBLISHED).getId();
        report(candidate, single, "{\"reason\": \"OTHER\", \"comment\": \"  \"}").andExpect(status().isCreated());
        report(candidate, jobId, "{\"reason\": \"SCAM\", \"comment\": \" On demande de l'argent \"}").andExpect(status().isCreated());
        report(other, jobId, "{\"reason\": \"MISLEADING\"}").andExpect(status().isCreated());

        pending().andExpect(jsonPath("$[*].title", contains("Offre douteuse", "Autre offre")))
                .andExpect(jsonPath("$[0].count").value(2))
                .andExpect(jsonPath("$[0].reports[?(@.reason == 'SCAM')].comment", contains("On demande de l'argent")))
                .andExpect(jsonPath("$[1].reports[0].comment").value(nullValue()))
                .andExpect(content().string(not(containsString(candidate.toString()))));
    }

    @Test
    void aCandidateReportsAnOfferOnlyOnceEvenAfterItsDismissal() throws Exception {
        report(candidate, jobId, "{\"reason\": \"SCAM\"}").andExpect(status().isCreated());
        report(candidate, jobId, "{\"reason\": \"OTHER\"}").andExpect(status().isConflict());

        dismiss(jobId).andExpect(status().isNoContent());
        pending().andExpect(jsonPath("$", empty()));
        dismiss(jobId).andExpect(status().isNotFound());
        report(candidate, jobId, "{\"reason\": \"SCAM\"}").andExpect(status().isConflict());
    }

    @Test
    void onlyPublishedOffersCanBeReported() throws Exception {
        UUID draft = saveJob(UUID.randomUUID(), "Brouillon", JobStatus.DRAFT).getId();
        report(candidate, draft, "{\"reason\": \"SCAM\"}").andExpect(status().isNotFound());
        report(candidate, UUID.randomUUID(), "{\"reason\": \"SCAM\"}").andExpect(status().isNotFound());
        assertThat(reports.count()).isZero();
    }

    @Test
    void invalidReportsGet400AndOtherRoles403() throws Exception {
        report(candidate, jobId, "{}").andExpect(status().isBadRequest()).andExpect(jsonPath("$.fieldErrors.reason").isNotEmpty());
        report(candidate, jobId, "{\"reason\": \"JALOUSIE\"}").andExpect(status().isBadRequest());
        report(candidate, jobId, "{\"reason\": \"SCAM\", \"comment\": \"%s\"}".formatted("c".repeat(1001))).andExpect(status().isBadRequest());
        report(candidate, "RECRUITER", jobId, "{\"reason\": \"SCAM\"}").andExpect(status().isForbidden());
        for (String role : new String[]{"CANDIDATE", "RECRUITER", "ADMIN"}) {
            mockMvc.perform(get("/internal/v1/jobs/reports").with(as(candidate, role))).andExpect(status().isForbidden());
            mockMvc.perform(post("/internal/v1/jobs/" + jobId + "/reports/dismissal").with(as(candidate, role))).andExpect(status().isForbidden());
        }
        assertThat(reports.count()).isZero();
    }

    @Test
    void moderatingTheOfferClosesItsReports() throws Exception {
        report(candidate, jobId, "{\"reason\": \"SCAM\"}").andExpect(status().isCreated());
        mockMvc.perform(patch("/internal/v1/jobs/" + jobId + "/moderation").with(as(service, "SERVICE"))
                .contentType(MediaType.APPLICATION_JSON).content("{\"reason\": \"Arnaque\"}")).andExpect(status().isOk());

        pending().andExpect(jsonPath("$", empty()));
        assertThat(reports.findAll()).singleElement().satisfies(report -> assertThat(report.getClosedAt()).isNotNull());
    }

    @Test
    void theDataOfACandidateIsExportedThenErasedWithoutTouchingTheOthers() throws Exception {
        for (UUID account : new UUID[]{candidate, other}) {
            report(account, jobId, "{\"reason\": \"SCAM\", \"comment\": \"Suspect\"}").andExpect(status().isCreated());
            alerts.save(JobAlert.builder().id(UUID.randomUUID()).candidateId(account).keyword("java").createdAt(Instant.now()).build());
            attempts.save(TestAttempt.builder().id(UUID.randomUUID()).jobId(jobId).candidateId(account)
                    .startedAt(Instant.now()).expiresAt(Instant.now()).submittedAt(Instant.now()).score(80).build());
        }

        String export = "/internal/v1/candidates/" + candidate + "/export";
        String body = mockMvc.perform(get(export).with(as(service, "SERVICE"))).andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        assertThat(body).contains("Suspect", "\"java\"", "\"score\":80");

        for (int i = 0; i < 2; i++) {
            mockMvc.perform(delete("/internal/v1/candidates/" + candidate + "/saved-jobs").with(as(service, "SERVICE")))
                    .andExpect(status().isNoContent());
        }
        assertThat(reports.findAll()).singleElement().satisfies(r -> assertThat(r.getCandidateId()).isEqualTo(other));
        assertThat(alerts.findAll()).singleElement().satisfies(a -> assertThat(a.getCandidateId()).isEqualTo(other));
        assertThat(attempts.findAll()).singleElement().satisfies(a -> assertThat(a.getCandidateId()).isEqualTo(other));
        alerts.deleteAll();
    }
}
