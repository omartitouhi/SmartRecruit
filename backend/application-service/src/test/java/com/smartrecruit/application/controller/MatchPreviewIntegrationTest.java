package com.smartrecruit.application.controller;

import com.smartrecruit.application.support.ApiTestSupport;
import com.smartrecruit.application.support.FakeServices;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.test.web.servlet.ResultActions;

import java.time.Instant;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** BE-MATCH-02 — GET /api/v1/applications/match-preview. */
class MatchPreviewIntegrationTest extends ApiTestSupport {

    private final UUID candidateId = UUID.randomUUID();
    private final UUID companyId = UUID.randomUUID();
    private final UUID jobId = UUID.randomUUID();
    private final Instant parsedAt = Instant.parse("2026-01-02T10:00:00Z");
    private final Instant jobUpdatedAt = Instant.parse("2026-01-01T10:00:00Z");

    @BeforeEach
    void happyStubs() {
        stubJob(jobId, companyId, "PUBLISHED", jobUpdatedAt);
        stubReadiness(candidateId, true, true, parsedAt);
        stubScore(70);
    }

    private ResultActions preview(String role, UUID job) throws Exception {
        return mockMvc.perform(as(get("/api/v1/applications/match-preview").param("jobId", job.toString()), candidateId, role));
    }

    @Test
    void returnsTheMatchScore() throws Exception {
        preview("CANDIDATE", jobId).andExpect(status().isOk())
                .andExpect(jsonPath("$.score").value(70.0))
                .andExpect(jsonPath("$.criteria[0].label").value("Skills"))
                .andExpect(jsonPath("$.criteria[0].weight").value(0.6))
                .andExpect(jsonPath("$.criteria[0].explanation").value("match"));
    }

    @Test
    void secondCallIsServedFromCacheWithoutCallingTheAi() throws Exception {
        preview("CANDIDATE", jobId).andExpect(status().isOk());
        stubScore(10);

        preview("CANDIDATE", jobId).andExpect(status().isOk()).andExpect(jsonPath("$.score").value(70.0));

        assertThat(FakeServices.calls(AI_SCORE)).hasSize(1);
    }

    @Test
    void newCvAnalysisRecomputes() throws Exception {
        preview("CANDIDATE", jobId).andExpect(status().isOk());
        stubReadiness(candidateId, true, true, parsedAt.plusSeconds(3600));
        stubScore(20);

        preview("CANDIDATE", jobId).andExpect(jsonPath("$.score").value(20.0));

        assertThat(FakeServices.calls(AI_SCORE)).hasSize(2);
    }

    @Test
    void leveledProfileSkillsAreSentToTheAiAndChangingALevelRecomputes() throws Exception {
        stubReadinessWithSkills("""
                [{"name": "Java", "level": "EXPERT", "years": 6}, {"name": "Docker", "level": null, "years": null}]""");
        FakeServices.on(AI_SCORE, 200, """
                {"score": 49.0, "uncappedScore": 72.5, "cappedAt": 49.0, "missingMandatorySkills": ["Kubernetes"],
                 "criteria": [{"label": "Compétences techniques", "weight": 0.5, "contribution": 30,
                               "explanation": "obligatoire manquante : Kubernetes."}]}""");

        preview("CANDIDATE", jobId).andExpect(status().isOk())
                .andExpect(jsonPath("$.score").value(49.0))
                .andExpect(jsonPath("$.uncappedScore").value(72.5))
                .andExpect(jsonPath("$.cappedAt").value(49.0))
                .andExpect(jsonPath("$.missingMandatorySkills[0]").value("Kubernetes"));
        assertThat(FakeServices.calls(AI_SCORE)).singleElement().satisfies(call -> assertThat(call.body())
                .contains("\"candidateSkills\":[{\"name\":\"Java\",\"level\":\"EXPERT\",\"years\":6}]")
                .doesNotContain("Docker"));

        preview("CANDIDATE", jobId).andExpect(jsonPath("$.cappedAt").value(49.0));
        assertThat(FakeServices.calls(AI_SCORE)).hasSize(1);

        stubReadinessWithSkills("[{\"name\": \"Java\", \"level\": \"ADVANCED\", \"years\": 6}]");
        stubScore(60);
        preview("CANDIDATE", jobId).andExpect(jsonPath("$.score").value(60.0))
                .andExpect(jsonPath("$.cappedAt").doesNotExist());
        assertThat(FakeServices.calls(AI_SCORE)).hasSize(2);
    }

    @Test
    void skillsWithoutLevelAreNotSentAndKeepTheCache() throws Exception {
        preview("CANDIDATE", jobId).andExpect(status().isOk());
        stubReadinessWithSkills("[{\"name\": \"Java\", \"level\": null}]");
        stubScore(10);

        preview("CANDIDATE", jobId).andExpect(jsonPath("$.score").value(70.0));

        assertThat(FakeServices.calls(AI_SCORE)).singleElement()
                .satisfies(call -> assertThat(call.body()).doesNotContain("candidateSkills"));
    }

    /** AI-MATCH-06 */
    @Test
    void profileLanguagesAreSentToTheAiAndChangingALevelRecomputes() throws Exception {
        stubReadinessWithSkills("[],\"languages\":[{\"language\":\"Anglais\",\"level\":\"B2\"},{\"language\":\"Arabe\",\"level\":null}]");
        preview("CANDIDATE", jobId).andExpect(status().isOk());
        assertThat(FakeServices.calls(AI_SCORE)).singleElement().satisfies(call -> assertThat(call.body())
                .contains("\"candidateLanguages\":[{\"language\":\"Anglais\",\"level\":\"B2\"},{\"language\":\"Arabe\",\"level\":null}]"));

        stubReadinessWithSkills("[],\"languages\":[{\"language\":\"Anglais\",\"level\":\"C1\"},{\"language\":\"Arabe\",\"level\":null}]");
        stubScore(90);
        preview("CANDIDATE", jobId).andExpect(jsonPath("$.score").value(90.0));
        assertThat(FakeServices.calls(AI_SCORE)).hasSize(2);
    }

    private void stubReadinessWithSkills(String skillsJson) {
        FakeServices.on("GET /internal/v1/candidates/" + candidateId + "/readiness", 200,
                "{\"profileComplete\":true,\"hasCv\":true,\"cvAnalysisStatus\":\"DONE\",\"cvParsedAt\":\"%s\",\"skills\":%s}"
                        .formatted(parsedAt, skillsJson));
    }

    @Test
    void editedJobRecomputes() throws Exception {
        preview("CANDIDATE", jobId).andExpect(status().isOk());
        stubJob(jobId, companyId, "PUBLISHED", jobUpdatedAt.plusSeconds(3600));
        stubScore(30);

        preview("CANDIDATE", jobId).andExpect(jsonPath("$.score").value(30.0));

        assertThat(FakeServices.calls(AI_SCORE)).hasSize(2);
    }

    @Test
    void unknownJobGets404() throws Exception {
        preview("CANDIDATE", UUID.randomUUID()).andExpect(status().isNotFound());
    }

    @Test
    void candidateWithoutAnalysedCvGets422() throws Exception {
        stubReadiness(candidateId, true, true, null);
        preview("CANDIDATE", jobId).andExpect(status().isUnprocessableEntity());
        assertThat(FakeServices.calls(AI_SCORE)).isEmpty();
    }

    @Test
    void candidateWithoutProfileGets422() throws Exception {
        FakeServices.on("GET /internal/v1/candidates/" + candidateId + "/readiness", 404, "");
        preview("CANDIDATE", jobId).andExpect(status().isUnprocessableEntity());
    }

    @Test
    void aiFailureGets503AndIsNotCached() throws Exception {
        FakeServices.on(AI_SCORE, 500, "");
        preview("CANDIDATE", jobId).andExpect(status().isServiceUnavailable());

        stubScore(66);
        preview("CANDIDATE", jobId).andExpect(status().isOk()).andExpect(jsonPath("$.score").value(66.0));
    }

    @Test
    void missingJobIdGets400() throws Exception {
        mockMvc.perform(as(get("/api/v1/applications/match-preview"), candidateId, "CANDIDATE"))
                .andExpect(status().isBadRequest());
    }

    @Test
    void recruiterAndAdminGet403() throws Exception {
        preview("RECRUITER", jobId).andExpect(status().isForbidden());
        preview("ADMIN", jobId).andExpect(status().isForbidden());
    }

    @Test
    void anonymousGets401() throws Exception {
        mockMvc.perform(get("/api/v1/applications/match-preview").param("jobId", jobId.toString()))
                .andExpect(status().isUnauthorized());
    }
}
