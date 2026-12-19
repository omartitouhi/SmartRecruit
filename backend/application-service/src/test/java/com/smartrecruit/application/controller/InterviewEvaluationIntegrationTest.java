package com.smartrecruit.application.controller;

import com.smartrecruit.application.model.Application;
import com.smartrecruit.application.model.ApplicationStatus;
import com.smartrecruit.application.model.Interview;
import com.smartrecruit.application.model.InterviewMode;
import com.smartrecruit.application.model.InterviewStatus;
import com.smartrecruit.application.repository.InterviewEvaluationRepository;
import com.smartrecruit.application.support.ApiTestSupport;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.ResultActions;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.nullValue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** BE-INT-03 — interview evaluation grid of the hiring team, never visible to the candidate. */
class InterviewEvaluationIntegrationTest extends ApiTestSupport {

    private static final String GRID = """
            {"scores": {"TECHNICAL_SKILLS": %d, "COMMUNICATION": %d, "MOTIVATION": %d, "CULTURE_FIT": %d},
             "opinion": "%s", "recommendation": "%s"}""";

    @Autowired
    private InterviewEvaluationRepository evaluations;

    private final UUID recruiterId = UUID.randomUUID();
    private final UUID colleagueId = UUID.randomUUID();
    private final UUID companyId = UUID.randomUUID();
    private final UUID candidateId = UUID.randomUUID();
    private Application application;

    @BeforeEach
    void setUp() {
        evaluations.deleteAll();
        stubCompanyOf(recruiterId, companyId);
        stubCompanyOf(colleagueId, companyId);
        application = save(Interview.builder().status(InterviewStatus.CONFIRMED)
                .scheduledAt(Instant.now().plus(1, ChronoUnit.DAYS)).durationMinutes(60).mode(InterviewMode.VIDEO).build());
    }

    private Application save(Interview interview) {
        return applications.save(Application.builder().id(UUID.randomUUID()).jobId(UUID.randomUUID())
                .candidateId(candidateId).companyId(companyId).status(ApplicationStatus.INTERVIEW)
                .appliedAt(Instant.now()).interview(interview).build());
    }

    private static String grid(int technical, int communication, int motivation, int culture, String opinion,
                               String recommendation) {
        return GRID.formatted(technical, communication, motivation, culture, opinion, recommendation);
    }

    private ResultActions evaluate(UUID applicationId, UUID caller, String role, String body) throws Exception {
        return mockMvc.perform(as(put("/api/v1/applications/" + applicationId + "/evaluations/me"), caller, role)
                .contentType(MediaType.APPLICATION_JSON).content(body));
    }

    private ResultActions evaluate(UUID caller, String body) throws Exception {
        return evaluate(application.getId(), caller, "RECRUITER", body);
    }

    private ResultActions summary(UUID caller, String role) throws Exception {
        return mockMvc.perform(as(get("/api/v1/applications/" + application.getId() + "/evaluations"), caller, role));
    }

    @Test
    void recruiterRecordsThenReplacesTheirOwnEvaluation() throws Exception {
        String id = evaluate(recruiterId, grid(4, 3, 5, 4, "Solide techniquement", "FAVORABLE"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.authorId").value(recruiterId.toString()))
                .andExpect(jsonPath("$.applicationId").value(application.getId().toString()))
                .andExpect(jsonPath("$.scores.TECHNICAL_SKILLS").value(4))
                .andExpect(jsonPath("$.scores.CULTURE_FIT").value(4))
                .andExpect(jsonPath("$.opinion").value("Solide techniquement"))
                .andExpect(jsonPath("$.recommendation").value("FAVORABLE"))
                .andReturn().getResponse().getContentAsString().replaceAll(".*\"id\":\"([^\"]+)\".*", "$1");

        evaluate(recruiterId, grid(2, 2, 3, 2, "  Réserves sur la communication  ", "RESERVE"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value(id))
                .andExpect(jsonPath("$.scores.TECHNICAL_SKILLS").value(2))
                .andExpect(jsonPath("$.opinion").value("Réserves sur la communication"))
                .andExpect(jsonPath("$.recommendation").value("RESERVE"));

        assertThat(evaluations.count()).isEqualTo(1);
    }

    @Test
    void summaryAveragesTheTeamEvaluations() throws Exception {
        evaluate(recruiterId, grid(4, 3, 5, 4, "Très bon profil", "FAVORABLE")).andExpect(status().isOk());
        evaluate(colleagueId, grid(3, 4, 4, 2, "Bon mais à confirmer", "RESERVE")).andExpect(status().isOk());

        summary(colleagueId, "RECRUITER").andExpect(status().isOk())
                .andExpect(jsonPath("$.applicationId").value(application.getId().toString()))
                .andExpect(jsonPath("$.count").value(2))
                .andExpect(jsonPath("$.criteria.length()").value(4))
                .andExpect(jsonPath("$.criteria[0].key").value("TECHNICAL_SKILLS"))
                .andExpect(jsonPath("$.criteria[0].label").value("Compétences techniques"))
                .andExpect(jsonPath("$.criteria[0].average").value(3.5))
                .andExpect(jsonPath("$.criteria[1].average").value(3.5))
                .andExpect(jsonPath("$.criteria[2].average").value(4.5))
                .andExpect(jsonPath("$.criteria[3].label").value("Adéquation culturelle"))
                .andExpect(jsonPath("$.criteria[3].average").value(3.0))
                .andExpect(jsonPath("$.overallAverage").value(3.6))
                .andExpect(jsonPath("$.recommendations.FAVORABLE").value(1))
                .andExpect(jsonPath("$.recommendations.RESERVE").value(1))
                .andExpect(jsonPath("$.recommendations.DEFAVORABLE").value(0))
                .andExpect(jsonPath("$.evaluations.length()").value(2))
                .andExpect(jsonPath("$.evaluations[0].authorId").value(recruiterId.toString()))
                .andExpect(jsonPath("$.evaluations[1].opinion").value("Bon mais à confirmer"));
        summary(UUID.randomUUID(), "ADMIN").andExpect(status().isOk()).andExpect(jsonPath("$.count").value(2));
    }

    @Test
    void emptySummaryHasNoAverages() throws Exception {
        summary(recruiterId, "RECRUITER").andExpect(status().isOk())
                .andExpect(jsonPath("$.count").value(0))
                .andExpect(jsonPath("$.overallAverage").value(nullValue()))
                .andExpect(jsonPath("$.criteria[0].average").value(nullValue()))
                .andExpect(jsonPath("$.evaluations.length()").value(0));
    }

    @Test
    void gridIsValidated() throws Exception {
        evaluate(recruiterId, grid(6, 3, 3, 3, "Avis", "FAVORABLE")).andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.message").value("Chaque critère se note de 1 à 5"));
        evaluate(recruiterId, grid(0, 3, 3, 3, "Avis", "FAVORABLE")).andExpect(status().isBadRequest());
        evaluate(recruiterId, """
                {"scores": {"TECHNICAL_SKILLS": 3, "COMMUNICATION": 3}, "opinion": "Avis", "recommendation": "RESERVE"}""")
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.message").value(org.hamcrest.Matchers.containsString("CULTURE_FIT")));
        evaluate(recruiterId, """
                {"scores": {"TECHNICAL_SKILLS": 3, "COMMUNICATION": 3, "MOTIVATION": 3, "CULTURE_FIT": 3, "HUMOUR": 5},
                 "opinion": "Avis", "recommendation": "RESERVE"}""").andExpect(status().isBadRequest());
        evaluate(recruiterId, """
                {"scores": {"TECHNICAL_SKILLS": null, "COMMUNICATION": 3, "MOTIVATION": 3, "CULTURE_FIT": 3},
                 "opinion": "Avis", "recommendation": "RESERVE"}""").andExpect(status().isBadRequest());
        evaluate(recruiterId, grid(3, 3, 3, 3, "   ", "FAVORABLE")).andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.fieldErrors.opinion").exists());
        evaluate(recruiterId, grid(3, 3, 3, 3, "a".repeat(2001), "FAVORABLE")).andExpect(status().isBadRequest());
        evaluate(recruiterId, grid(3, 3, 3, 3, "Avis", "PEUT_ETRE")).andExpect(status().isBadRequest());
        evaluate(recruiterId, "{\"opinion\": \"Avis\"}").andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.fieldErrors.scores").exists())
                .andExpect(jsonPath("$.fieldErrors.recommendation").exists());
        assertThat(evaluations.count()).isZero();
    }

    @Test
    void interviewMustBeConfirmedOrPassed() throws Exception {
        Instant past = Instant.now().minus(1, ChronoUnit.HOURS);
        Application proposed = save(Interview.builder().status(InterviewStatus.PROPOSED).mode(InterviewMode.VIDEO)
                .durationMinutes(60).build());
        Application cancelled = save(Interview.builder().status(InterviewStatus.CANCELLED).scheduledAt(past)
                .mode(InterviewMode.VIDEO).durationMinutes(60).build());
        Application none = save(null);
        Application legacyPlanned = save(Interview.builder().scheduledAt(Instant.now().plus(2, ChronoUnit.DAYS))
                .mode(InterviewMode.PHONE).durationMinutes(30).build());
        Application proposedButPassed = save(Interview.builder().status(InterviewStatus.PROPOSED).scheduledAt(past)
                .mode(InterviewMode.VIDEO).durationMinutes(60).build());
        String body = grid(3, 3, 3, 3, "Avis", "RESERVE");

        for (Application refused : new Application[]{proposed, cancelled, none}) {
            evaluate(refused.getId(), recruiterId, "RECRUITER", body).andExpect(status().isConflict())
                    .andExpect(jsonPath("$.message").value("L'entretien doit être confirmé (ou passé) pour être évalué"));
        }
        evaluate(legacyPlanned.getId(), recruiterId, "RECRUITER", body).andExpect(status().isOk());
        evaluate(proposedButPassed.getId(), recruiterId, "RECRUITER", body).andExpect(status().isOk());
    }

    @Test
    void otherCompanyAndUnknownApplicationAreRefused() throws Exception {
        UUID stranger = UUID.randomUUID();
        stubCompanyOf(stranger, UUID.randomUUID());

        evaluate(stranger, grid(3, 3, 3, 3, "Avis", "RESERVE")).andExpect(status().isForbidden());
        summary(stranger, "RECRUITER").andExpect(status().isForbidden());
        evaluate(UUID.randomUUID(), recruiterId, "RECRUITER", grid(3, 3, 3, 3, "Avis", "RESERVE"))
                .andExpect(status().isNotFound());
        assertThat(evaluations.count()).isZero();
    }

    @Test
    void candidateAndAdminNeverWriteAndCandidateNeverReads() throws Exception {
        evaluate(recruiterId, grid(4, 4, 4, 4, "Confidentiel équipe", "FAVORABLE")).andExpect(status().isOk());

        summary(candidateId, "CANDIDATE").andExpect(status().isForbidden());
        evaluate(application.getId(), candidateId, "CANDIDATE", grid(5, 5, 5, 5, "Moi", "FAVORABLE"))
                .andExpect(status().isForbidden());
        evaluate(application.getId(), UUID.randomUUID(), "ADMIN", grid(5, 5, 5, 5, "Admin", "FAVORABLE"))
                .andExpect(status().isForbidden());
        mockMvc.perform(as(get("/api/v1/applications/me"), candidateId, "CANDIDATE")).andExpect(status().isOk())
                .andExpect(content().string(org.hamcrest.Matchers.not(org.hamcrest.Matchers.containsString("Confidentiel"))));
    }

    @Test
    void personalDataExportStaysFreeOfEvaluationsAndErasureDeletesThem() throws Exception {
        evaluate(recruiterId, grid(4, 4, 4, 4, "Confidentiel équipe", "FAVORABLE")).andExpect(status().isOk());
        UUID service = new UUID(0, 0);

        mockMvc.perform(as(get("/internal/v1/candidates/" + candidateId + "/export"), service, "SERVICE"))
                .andExpect(status().isOk())
                .andExpect(content().string(org.hamcrest.Matchers.not(org.hamcrest.Matchers.anyOf(
                        org.hamcrest.Matchers.containsString("Confidentiel"),
                        org.hamcrest.Matchers.containsString("TECHNICAL_SKILLS"),
                        org.hamcrest.Matchers.containsString("FAVORABLE")))));

        mockMvc.perform(as(delete("/internal/v1/candidates/" + candidateId + "/data"), service, "SERVICE"))
                .andExpect(status().isNoContent());
        assertThat(evaluations.count()).isZero();
    }
}
