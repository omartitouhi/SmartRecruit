package com.smartrecruit.dashboard.controller;

import com.smartrecruit.dashboard.model.AuditLogEntry;
import com.smartrecruit.dashboard.repository.AuditLogRepository;
import com.smartrecruit.dashboard.support.AbstractUpstreamIntegrationTest;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;

import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** BE-ADMIN-02 — PATCH /api/v1/dashboard/admin/jobs/{id}/moderation proxied to job-service. */
class AdminJobModerationIntegrationTest extends AbstractUpstreamIntegrationTest {

    private static final String URL = "/api/v1/dashboard/admin/jobs/{id}/moderation";

    private static final String REPORTS = "/api/v1/dashboard/admin/jobs/reports";

    @Autowired
    private AuditLogRepository auditLog;

    private final UUID jobId = UUID.randomUUID();
    private final String upstreamPath = "/internal/v1/jobs/" + jobId + "/moderation";

    @BeforeEach
    void setUp() {
        auditLog.deleteAll();
    }

    private static String reason(String text) {
        return "{\"reason\": \"" + text + "\"}";
    }

    @Test
    void relaysTheReasonReturnsTheJobAndAuditsTheModeration() throws Exception {
        UUID admin = UUID.randomUUID();
        FAKE.respond("PATCH", upstreamPath, 200,
                "{\"id\": \"%s\", \"title\": \"Dev Java\", \"status\": \"MODERATED\", \"moderationReason\": \"Offre trompeuse\"}"
                        .formatted(jobId));

        perform(patch(URL, jobId).contentType(MediaType.APPLICATION_JSON).content(reason("Offre trompeuse")),
                admin, "ADMIN")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value(jobId.toString()))
                .andExpect(jsonPath("$.status").value("MODERATED"))
                .andExpect(jsonPath("$.moderationReason").value("Offre trompeuse"));

        var call = FAKE.callsTo("PATCH", upstreamPath).getFirst();
        assertThat(call.body()).contains("\"reason\":\"Offre trompeuse\"");
        assertThat(call.role()).isEqualTo("SERVICE");
        assertThat(call.h2cUpgrade()).isFalse();
        AuditLogEntry entry = auditLog.findAll().getFirst();
        assertThat(entry.getAction()).isEqualTo("JOB_MODERATED");
        assertThat(entry.getActorId()).isEqualTo(admin);
        assertThat(entry.getResourceType()).isEqualTo("JOB");
        assertThat(entry.getResourceId()).isEqualTo(jobId);
    }

    @Test
    void reasonIsSanitizedBeforeBeingForwarded() throws Exception {
        FAKE.respond("PATCH", upstreamPath, 200, "{\"id\": \"%s\"}".formatted(jobId));

        asAdmin(patch(URL, jobId).contentType(MediaType.APPLICATION_JSON)
                .content(reason("Spam <script>alert(1)</script>"))).andExpect(status().isOk());

        assertThat(FAKE.callsTo("PATCH", upstreamPath).getFirst().body()).contains("Spam").doesNotContain("script");
    }

    @Test
    void unknownJobIs404AndNothingIsAudited() throws Exception {
        FAKE.respond("PATCH", upstreamPath, 404, "{\"message\": \"Offre introuvable\"}");

        asAdmin(patch(URL, jobId).contentType(MediaType.APPLICATION_JSON).content(reason("x")))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.message").value("Offre introuvable"));
        assertThat(auditLog.count()).isZero();
    }

    @Test
    void jobServiceFailureIs502() throws Exception {
        FAKE.respond("PATCH", upstreamPath, 500, "boom");

        asAdmin(patch(URL, jobId).contentType(MediaType.APPLICATION_JSON).content(reason("x")))
                .andExpect(status().isBadGateway());
        assertThat(auditLog.count()).isZero();
    }

    @Test
    void reasonIsRequiredAndLimitedTo500Characters() throws Exception {
        for (String body : new String[]{"{}", reason("  "), reason("a".repeat(501))}) {
            asAdmin(patch(URL, jobId).contentType(MediaType.APPLICATION_JSON).content(body))
                    .andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.fieldErrors.reason").exists());
        }
        assertThat(FAKE.calls()).isEmpty();
        FAKE.respond("PATCH", upstreamPath, 200, "{\"id\": \"%s\"}".formatted(jobId));
        asAdmin(patch(URL, jobId).contentType(MediaType.APPLICATION_JSON).content(reason("a".repeat(500))))
                .andExpect(status().isOk());
    }

    @Test
    void recruitersAndCandidatesAreDenied() throws Exception {
        for (String role : new String[]{"RECRUITER", "CANDIDATE"}) {
            perform(patch(URL, jobId).contentType(MediaType.APPLICATION_JSON).content(reason("x")),
                    UUID.randomUUID(), role).andExpect(status().isForbidden());
        }
        mockMvc.perform(patch(URL, jobId).contentType(MediaType.APPLICATION_JSON).content(reason("x")))
                .andExpect(status().isUnauthorized());
        assertThat(FAKE.calls()).isEmpty();
    }

    /** BE-ADMIN-04. */
    @Test
    void adminsReadTheReportedOffers() throws Exception {
        FAKE.respond("GET", "/internal/v1/jobs/reports", 200, "[{\"jobId\": \"%s\", \"reports\": 3}]".formatted(jobId));

        asAdmin(get(REPORTS)).andExpect(status().isOk())
                .andExpect(jsonPath("$[0].jobId").value(jobId.toString()))
                .andExpect(jsonPath("$[0].reports").value(3));
        perform(get(REPORTS), UUID.randomUUID(), "RECRUITER").andExpect(status().isForbidden());

        FAKE.respond("GET", "/internal/v1/jobs/reports", 500, "");
        asAdmin(get(REPORTS)).andExpect(status().isBadGateway());
    }

    @Test
    void dismissingReportsIsRelayedAndAuditedOnlyWhenItSucceeds() throws Exception {
        String dismissal = "/internal/v1/jobs/" + jobId + "/reports/dismissal";
        String url = "/api/v1/dashboard/admin/jobs/{id}/reports/dismissal";
        UUID admin = UUID.randomUUID();

        // refusals of job-service are relayed, with a default message when it gives none
        asAdmin(post(url, jobId)).andExpect(status().isNotFound())
                .andExpect(jsonPath("$.message").value("Ressource introuvable"));
        FAKE.respond("POST", dismissal, 409, "not json");
        asAdmin(post(url, jobId)).andExpect(status().isConflict())
                .andExpect(jsonPath("$.message").value("Requête refusée"));
        FAKE.respond("POST", dismissal, 400, "{\"error\": \"sans message\"}");
        asAdmin(post(url, jobId)).andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.message").value("Requête refusée"));
        perform(post(url, jobId), admin, "CANDIDATE").andExpect(status().isForbidden());
        assertThat(auditLog.count()).isZero();

        FAKE.respond("POST", dismissal, 204, "");
        perform(post(url, jobId), admin, "ADMIN").andExpect(status().isNoContent());
        AuditLogEntry entry = auditLog.findAll().getFirst();
        assertThat(entry.getAction()).isEqualTo("JOB_REPORTS_DISMISSED");
        assertThat(entry.getActorId()).isEqualTo(admin);
        assertThat(entry.getResourceId()).isEqualTo(jobId);
    }
}
