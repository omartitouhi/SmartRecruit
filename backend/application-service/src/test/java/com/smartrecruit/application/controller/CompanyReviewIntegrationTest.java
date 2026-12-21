package com.smartrecruit.application.controller;

import com.jayway.jsonpath.JsonPath;
import com.smartrecruit.application.model.Application;
import com.smartrecruit.application.model.ApplicationStatus;
import com.smartrecruit.application.repository.CompanyReviewRepository;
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
import static org.awaitility.Awaitility.await;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.not;
import static org.hamcrest.Matchers.nullValue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** BE-COMP-06 — reviews of companies: who may write, moderation, averages, reports, right to be forgotten. */
class CompanyReviewIntegrationTest extends ApiTestSupport {

    private static final String AUDIT = "POST /internal/v1/audit-events";

    @Autowired
    private CompanyReviewRepository reviews;

    private final UUID companyId = UUID.randomUUID();
    private final UUID candidateId = UUID.randomUUID();
    private final UUID adminId = UUID.randomUUID();

    @BeforeEach
    void clean() {
        reviews.deleteAll();
        FakeServices.on(AUDIT, 201, "");
    }

    private UUID application(UUID candidate, ApplicationStatus status) {
        return applications.save(Application.builder().id(UUID.randomUUID()).jobId(UUID.randomUUID()).candidateId(candidate)
                .companyId(companyId).status(status).appliedAt(Instant.now()).build()).getId();
    }

    private static String body(int process, int communication, int transparency, int welcome, String comment) {
        return """
                {"ratings": {"PROCESS": %d, "COMMUNICATION": %d, "TRANSPARENCY": %d, "WELCOME": %d}, "comment": "%s"}"""
                .formatted(process, communication, transparency, welcome, comment);
    }

    private ResultActions review(UUID application, UUID caller, String role, String json) throws Exception {
        return mockMvc.perform(as(post("/api/v1/applications/" + application + "/review"), caller, role)
                .contentType(MediaType.APPLICATION_JSON).content(json));
    }

    private String reviewed(UUID candidate, String json) throws Exception {
        return JsonPath.read(review(application(candidate, ApplicationStatus.REJECTED), candidate, "CANDIDATE", json)
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString(), "$.id");
    }

    private ResultActions moderate(String id, String json, String role) throws Exception {
        return mockMvc.perform(as(patch("/api/v1/applications/reviews/" + id + "/moderation"), adminId, role)
                .contentType(MediaType.APPLICATION_JSON).content(json));
    }

    private ResultActions report(String id, String reason) throws Exception {
        return mockMvc.perform(as(post("/api/v1/applications/reviews/" + id + "/report"), UUID.randomUUID(), "RECRUITER")
                .contentType(MediaType.APPLICATION_JSON).content("{\"reason\": \"" + reason + "\"}"));
    }

    private ResultActions companyPage() throws Exception {
        return mockMvc.perform(as(get("/api/v1/applications/reviews?companyId=" + companyId), UUID.randomUUID(), "CANDIDATE"))
                .andExpect(status().isOk());
    }

    private ResultActions queue(String status) throws Exception {
        return mockMvc.perform(as(get("/api/v1/applications/reviews/moderation?status=" + status), adminId, "ADMIN"));
    }

    @Test
    void aReviewIsPublishedOnlyAfterModeration() throws Exception {
        String id = reviewed(candidateId, body(4, 3, 5, 4, " Échanges clairs "));
        companyPage().andExpect(jsonPath("$.count").value(0)).andExpect(jsonPath("$.overallAverage").value(nullValue()))
                .andExpect(jsonPath("$.criteria.length()").value(4));
        queue("PENDING").andExpect(status().isOk()).andExpect(jsonPath("$.content[0].id").value(id))
                .andExpect(jsonPath("$.content[0].companyId").value(companyId.toString()));
        mockMvc.perform(as(get("/api/v1/applications/reviews/me"), candidateId, "CANDIDATE"))
                .andExpect(jsonPath("$[0].status").value("PENDING")).andExpect(jsonPath("$[0].comment").value("Échanges clairs"));

        moderate(id, "{\"status\": \"PUBLISHED\"}", "ADMIN").andExpect(status().isOk());
        String second = reviewed(UUID.randomUUID(), body(2, 4, 4, 5, "Réponse tardive"));
        moderate(second, "{\"status\": \"PUBLISHED\"}", "ADMIN").andExpect(status().isOk());

        companyPage().andExpect(jsonPath("$.count").value(2))
                .andExpect(jsonPath("$.criteria[0].key").value("PROCESS"))
                .andExpect(jsonPath("$.criteria[0].average").value(3.0))
                .andExpect(jsonPath("$.criteria[1].average").value(3.5))
                .andExpect(jsonPath("$.overallAverage").value(3.9))
                .andExpect(jsonPath("$.content[0].comment").value("Réponse tardive"))
                .andExpect(content().string(not(containsString(candidateId.toString()))));
        await().untilAsserted(() -> assertThat(FakeServices.calls(AUDIT)).hasSize(2)
                .allSatisfy(call -> assertThat(call.body()).contains("COMPANY_REVIEW_PUBLISHED", adminId.toString())));
        assertThat(notifications.findAll()).extracting("type").containsOnly("REVIEW_PUBLISHED");
    }

    @Test
    void onlyAFinishedApplicationOfTheCallerGivesAReviewOnce() throws Exception {
        String ok = body(3, 3, 3, 3, "Avis");
        for (ApplicationStatus unfinished : new ApplicationStatus[]{ApplicationStatus.RECEIVED, ApplicationStatus.IN_REVIEW,
                ApplicationStatus.INTERVIEW, ApplicationStatus.WITHDRAWN}) {
            review(application(candidateId, unfinished), candidateId, "CANDIDATE", ok).andExpect(status().isForbidden());
        }
        UUID accepted = application(candidateId, ApplicationStatus.ACCEPTED);
        review(accepted, UUID.randomUUID(), "CANDIDATE", ok).andExpect(status().isForbidden());
        review(accepted, candidateId, "RECRUITER", ok).andExpect(status().isForbidden());
        review(UUID.randomUUID(), candidateId, "CANDIDATE", ok).andExpect(status().isNotFound());
        assertThat(reviews.count()).isZero();

        review(accepted, candidateId, "CANDIDATE", ok).andExpect(status().isCreated());
        review(accepted, candidateId, "CANDIDATE", ok).andExpect(status().isConflict());
        assertThat(reviews.count()).isEqualTo(1);
    }

    @Test
    void ratingsAndCommentAreValidated() throws Exception {
        UUID accepted = application(candidateId, ApplicationStatus.ACCEPTED);
        for (String bad : new String[]{body(0, 3, 3, 3, "x"), body(3, 6, 3, 3, "x"), body(3, 3, 3, 3, " "),
                body(3, 3, 3, 3, "x".repeat(2001)), "{\"ratings\": {\"PROCESS\": 3}, \"comment\": \"x\"}", "{\"comment\": \"x\"}"}) {
            review(accepted, candidateId, "CANDIDATE", bad).andExpect(status().isBadRequest());
        }
        assertThat(reviews.count()).isZero();
    }

    @Test
    void aReportedReviewCanBeHiddenAndTheActionIsAudited() throws Exception {
        String id = reviewed(candidateId, body(1, 1, 1, 1, "Propos déplacés"));
        report(id, "Insultes").andExpect(status().isNotFound()); // not published yet
        moderate(id, "{\"status\": \"PUBLISHED\"}", "ADMIN").andExpect(status().isOk());

        report(id, " ").andExpect(status().isBadRequest());
        report(id, "Insultes").andExpect(status().isNoContent());
        report(id, "Autre motif").andExpect(status().isNoContent());
        companyPage().andExpect(jsonPath("$.count").value(1));
        queue("REPORTED").andExpect(jsonPath("$.totalElements").value(1))
                .andExpect(jsonPath("$.content[0].reportReason").value("Insultes"));

        moderate(id, "{\"status\": \"HIDDEN\", \"reason\": \"Propos injurieux\"}", "ADMIN").andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("HIDDEN")).andExpect(jsonPath("$.reportedAt").value(nullValue()));
        companyPage().andExpect(jsonPath("$.count").value(0));
        queue("REPORTED").andExpect(jsonPath("$.totalElements").value(0));
        queue("HIDDEN").andExpect(jsonPath("$.totalElements").value(1));
        await().untilAsserted(() -> assertThat(FakeServices.calls(AUDIT)).anySatisfy(call -> assertThat(call.body())
                .contains("COMPANY_REVIEW_HIDDEN", "COMPANY_REVIEW", id, adminId.toString())));
        mockMvc.perform(as(get("/api/v1/applications/reviews/me"), candidateId, "CANDIDATE"))
                .andExpect(jsonPath("$[0].moderationReason").value("Propos injurieux"));
    }

    @Test
    void moderationIsForAdmins() throws Exception {
        String id = reviewed(candidateId, body(3, 3, 3, 3, "Avis"));
        moderate(id, "{\"status\": \"PUBLISHED\"}", "RECRUITER").andExpect(status().isForbidden());
        moderate(id, "{\"status\": \"PUBLISHED\"}", "CANDIDATE").andExpect(status().isForbidden());
        moderate(id, "{\"status\": \"PENDING\"}", "ADMIN").andExpect(status().isBadRequest());
        moderate(id, "{}", "ADMIN").andExpect(status().isBadRequest());
        moderate(UUID.randomUUID().toString(), "{\"status\": \"HIDDEN\"}", "ADMIN").andExpect(status().isNotFound());
        queue("AUTRE").andExpect(status().isBadRequest());
        mockMvc.perform(as(get("/api/v1/applications/reviews/moderation"), candidateId, "CANDIDATE")).andExpect(status().isForbidden());
        mockMvc.perform(get("/api/v1/applications/reviews?companyId=" + companyId)).andExpect(status().isUnauthorized());
    }

    @Test
    void personalDataExportHoldsTheReviewsAndErasureDeletesThem() throws Exception {
        reviewed(candidateId, body(3, 3, 3, 3, "Mon avis"));
        reviewed(UUID.randomUUID(), body(3, 3, 3, 3, "Autre avis"));
        UUID service = new UUID(0, 0);
        mockMvc.perform(as(get("/internal/v1/candidates/" + candidateId + "/export"), service, "SERVICE"))
                .andExpect(jsonPath("$.reviews.length()").value(1)).andExpect(jsonPath("$.reviews[0].comment").value("Mon avis"));
        mockMvc.perform(as(delete("/internal/v1/candidates/" + candidateId + "/data"), service, "SERVICE"))
                .andExpect(status().isNoContent());
        assertThat(reviews.findAll()).singleElement().satisfies(r -> assertThat(r.getComment()).isEqualTo("Autre avis"));
    }
}
