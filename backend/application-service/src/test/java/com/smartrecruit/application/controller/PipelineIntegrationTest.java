package com.smartrecruit.application.controller;

import com.jayway.jsonpath.JsonPath;
import com.smartrecruit.application.model.Application;
import com.smartrecruit.application.model.ApplicationStatus;
import com.smartrecruit.application.model.Interview;
import com.smartrecruit.application.model.InterviewMode;
import com.smartrecruit.application.model.InterviewStatus;
import com.smartrecruit.application.model.StatusHistoryEntry;
import com.smartrecruit.application.repository.InterviewEvaluationRepository;
import com.smartrecruit.application.repository.PipelineRepository;
import com.smartrecruit.application.support.ApiTestSupport;
import com.smartrecruit.application.support.FakeServices;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.test.web.servlet.ResultActions;

import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.nullValue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** Hiring pipeline: stages (BE-PIPE-01/02), interview rounds (03), rules (04) and bulk moves (05). */
class PipelineIntegrationTest extends ApiTestSupport {

    private static final String DEFAULT = "/api/v1/applications/pipelines/default";
    private static final String FOUR_STAGES = """
            {"stages":[{"name":"Tri","phase":"IN_REVIEW"},{"name":"Appel","phase":"IN_REVIEW"},
            {"name":"Entretien RH","phase":"INTERVIEW"},
            {"name":"Entretien technique","phase":"INTERVIEW","criteria":["Java","SQL"],"interviewers":[%s]}],"rules":[%s]}""";

    @Autowired
    private PipelineRepository pipelines;

    @Autowired
    private InterviewEvaluationRepository evaluations;

    private final UUID owner = UUID.randomUUID();
    private final UUID member = UUID.randomUUID();
    private final UUID stranger = UUID.randomUUID();
    private final UUID company = UUID.randomUUID();
    private final UUID job = UUID.randomUUID();
    private final UUID service = new UUID(0, 0);

    @BeforeEach
    void stubs() {
        pipelines.deleteAll();
        evaluations.deleteAll();
        stubMembership(owner, company, "OWNER");
        stubMembership(member, company, "MEMBER");
        stubCompanyOf(stranger, UUID.randomUUID());
        stubMembers(company, owner, member);
        stubJob(job, company, "PUBLISHED", Instant.now());
        FakeServices.on("POST /internal/v1/audit-events", 201, "");
    }

    private Application.ApplicationBuilder application(ApplicationStatus status) {
        return Application.builder().id(UUID.randomUUID()).jobId(job).candidateId(UUID.randomUUID()).companyId(company)
                .status(status).appliedAt(Instant.parse("2026-03-01T08:00:00Z"));
    }

    private Application save(ApplicationStatus status) {
        return applications.save(application(status).build());
    }

    private Application reload(Application application) {
        return applications.findById(application.getId()).orElseThrow();
    }

    /** @return the ids of the four stages */
    private List<UUID> fourStages(String rules) throws Exception {
        String body = call(put("/api/v1/applications/pipelines/jobs/" + job), member, "RECRUITER",
                FOUR_STAGES.formatted("\"" + owner + "\"", rules)).andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        List<String> ids = JsonPath.read(body, "$.stages[*].id");
        return ids.stream().map(UUID::fromString).toList();
    }

    private ResultActions moveTo(Application application, UUID stage, String extra) throws Exception {
        return call(patch("/api/v1/applications/" + application.getId() + "/status"), member, "RECRUITER",
                "{\"stageId\":\"" + stage + "\"" + extra + "}");
    }

    private static Interview held() {
        return Interview.builder().scheduledAt(Instant.now().minus(Duration.ofHours(2))).durationMinutes(45)
                .mode(InterviewMode.VIDEO).status(InterviewStatus.CONFIRMED).build();
    }

    @Test
    void anOfferFollowsTheStandardStagesThenThoseOfItsCompanyThenItsOwn() throws Exception {
        String ofJob = "/api/v1/applications/pipelines/jobs/" + job;
        call(get(ofJob), member, "RECRUITER", null).andExpect(status().isOk())
                .andExpect(jsonPath("$.source").value("STANDARD")).andExpect(jsonPath("$.stages.length()").value(2));

        String request = FOUR_STAGES.formatted("", "");
        call(put(DEFAULT), member, "RECRUITER", request).andExpect(status().isForbidden());
        call(put(DEFAULT), owner, "RECRUITER", request).andExpect(status().isOk());
        call(get(ofJob), member, "RECRUITER", null).andExpect(jsonPath("$.source").value("COMPANY"))
                .andExpect(jsonPath("$.stages.length()").value(4));

        call(put(ofJob), member, "RECRUITER", "{\"stages\":[{\"name\":\"A\",\"phase\":\"IN_REVIEW\"},{\"name\":\"B\",\"phase\":\"INTERVIEW\"}]}")
                .andExpect(status().isOk()).andExpect(jsonPath("$.source").value("JOB"));
        call(get(DEFAULT), member, "RECRUITER", null).andExpect(jsonPath("$.stages.length()").value(4));

        call(delete(ofJob), member, "RECRUITER", null).andExpect(status().isOk()).andExpect(jsonPath("$.source").value("COMPANY"));
        call(get(ofJob), stranger, "RECRUITER", null).andExpect(status().isForbidden());
        call(put(ofJob), stranger, "RECRUITER", request).andExpect(status().isForbidden());
        call(get(ofJob), UUID.randomUUID(), "ADMIN", null).andExpect(status().isOk());
        call(get(ofJob), UUID.randomUUID(), "CANDIDATE", null).andExpect(status().isForbidden());
    }

    @Test
    void anIncoherentPipelineIsRefused() throws Exception {
        for (String stages : List.of(
                "", "{\"name\":\"A\",\"phase\":\"IN_REVIEW\"}",
                "{\"name\":\"A\",\"phase\":\"INTERVIEW\"},{\"name\":\"B\",\"phase\":\"IN_REVIEW\"}",
                "{\"name\":\"A\",\"phase\":\"IN_REVIEW\"},{\"name\":\"a \",\"phase\":\"INTERVIEW\"}",
                "{\"name\":\"A\",\"phase\":\"IN_REVIEW\"},{\"name\":\"B\",\"phase\":\"INTERVIEW\"},{\"name\":\"C\",\"phase\":\"ACCEPTED\"}",
                "{\"name\":\" \",\"phase\":\"IN_REVIEW\"},{\"name\":\"B\",\"phase\":\"INTERVIEW\"}",
                "{\"name\":\"A\",\"phase\":\"IN_REVIEW\"},{\"name\":\"B\",\"phase\":\"INTERVIEW\",\"criteria\":[\"SQL\",\"sql\"]}",
                "{\"name\":\"A\",\"phase\":\"IN_REVIEW\"},{\"name\":\"B\",\"phase\":\"INTERVIEW\",\"interviewers\":[\"" + stranger + "\"]}")) {
            call(put(DEFAULT), owner, "RECRUITER", "{\"stages\":[" + stages + "]}").andExpect(status().isBadRequest());
        }
        String rule = "{\"trigger\":\"TEST_PASSED\",\"targetStage\":%d}";
        call(put(DEFAULT), owner, "RECRUITER", FOUR_STAGES.formatted("", rule.formatted(4))).andExpect(status().isBadRequest());
        call(put(DEFAULT), owner, "RECRUITER", FOUR_STAGES.formatted("", rule.formatted(1) + "," + rule.formatted(2)))
                .andExpect(status().isBadRequest());
        assertThat(pipelines.count()).isZero();
    }

    @Test
    void movingBetweenStagesOfOnePhaseStaysInternalUnlessThereIsAMessage() throws Exception {
        List<UUID> stages = fourStages("");
        Application application = save(ApplicationStatus.RECEIVED);

        moveTo(application, stages.get(0), "").andExpect(status().isOk()).andExpect(jsonPath("$.status").value("IN_REVIEW"));
        assertThat(notifications.count()).isEqualTo(1);
        moveTo(application, stages.get(1), "").andExpect(status().isOk()).andExpect(jsonPath("$.stageId").value(stages.get(1).toString()))
                .andExpect(jsonPath("$.statusHistory[1].stageName").value("Appel"));
        moveTo(application, stages.get(1), "").andExpect(status().isConflict());
        assertThat(notifications.count()).isEqualTo(1);
        moveTo(application, stages.get(0), ",\"message\":\"Une question\"").andExpect(status().isOk());
        assertThat(notifications.count()).isEqualTo(2);

        call(get("/api/v1/applications/me"), application.getCandidateId(), "CANDIDATE", null)
                .andExpect(jsonPath("$[0].statusHistory.length()").value(2))
                .andExpect(jsonPath("$[0].statusHistory[1].message").value("Une question"))
                .andExpect(jsonPath("$[0].statusHistory[1].stageName").value(nullValue()))
                .andExpect(jsonPath("$[0].stageId").value(nullValue()));

        moveTo(application, UUID.randomUUID(), "").andExpect(status().isBadRequest());
        moveTo(application, stages.get(2), ",\"status\":\"ACCEPTED\"").andExpect(status().isBadRequest());
        call(patch("/api/v1/applications/" + application.getId() + "/status"), member, "RECRUITER", "{}").andExpect(status().isBadRequest());
        moveTo(application, stages.get(3), "").andExpect(status().isOk()).andExpect(jsonPath("$.status").value("INTERVIEW"));
        moveTo(application, stages.get(0), "").andExpect(status().isBadRequest());
    }

    @Test
    void theInterviewersOfAStageAreToldExceptTheOneWhoMoved() throws Exception {
        List<UUID> stages = fourStages("");
        moveTo(save(ApplicationStatus.RECEIVED), stages.get(3), "").andExpect(status().isOk());

        assertThat(notifications.findAll()).filteredOn(n -> n.getType().equals("STAGE_ENTERED")).singleElement()
                .satisfies(n -> assertThat(n.getUserId()).isEqualTo(owner));
    }

    @Test
    void aStageWithCandidatesCannotDisappearAndTheOthersKeepTheirs() throws Exception {
        Application waiting = save(ApplicationStatus.IN_REVIEW);
        String own = "/api/v1/applications/pipelines/jobs/" + job;
        // The candidate is in the standard stage, which the new pipeline does not have.
        call(put(own), member, "RECRUITER", FOUR_STAGES.formatted("", "")).andExpect(status().isConflict());

        String kept = "{\"stages\":[{\"name\":\"Avant\",\"phase\":\"IN_REVIEW\"},{\"id\":\"%s\",\"name\":\"Revue\",\"phase\":\"IN_REVIEW\"},"
                + "{\"name\":\"Entretien\",\"phase\":\"INTERVIEW\"}]}";
        call(put(own), member, "RECRUITER", kept.formatted(new UUID(0, 1))).andExpect(status().isOk());
        assertThat(reload(waiting).getStageId()).isEqualTo(new UUID(0, 1));

        call(delete(own), member, "RECRUITER", null).andExpect(status().isOk());
        assertThat(pipelines.count()).isZero();
    }

    @Test
    void changingTheDefaultLeavesTheOffersWithTheirOwnPipelineAlone() throws Exception {
        List<UUID> stages = fourStages("");
        moveTo(save(ApplicationStatus.RECEIVED), stages.get(1), "").andExpect(status().isOk());

        call(put(DEFAULT), owner, "RECRUITER", "{\"stages\":[{\"name\":\"A\",\"phase\":\"IN_REVIEW\"},{\"name\":\"B\",\"phase\":\"INTERVIEW\"}]}")
                .andExpect(status().isOk());
        call(delete("/api/v1/applications/pipelines/jobs/" + job), member, "RECRUITER", null).andExpect(status().isConflict());
    }

    @Test
    void eachRoundHasItsInterviewAndItsGrid() throws Exception {
        List<UUID> stages = fourStages("");
        Application application = applications.save(application(ApplicationStatus.INTERVIEW).stageId(stages.get(2)).interview(held()).build());
        String mine = "/api/v1/applications/" + application.getId() + "/evaluations/me";
        String evaluation = "{\"scores\":{%s},\"opinion\":\"Bien\",\"recommendation\":\"FAVORABLE\"}";
        String standard = "\"TECHNICAL_SKILLS\":4,\"COMMUNICATION\":4,\"MOTIVATION\":4,\"CULTURE_FIT\":4";
        call(put(mine), member, "RECRUITER", evaluation.formatted(standard)).andExpect(status().isOk());

        moveTo(application, stages.get(3), "").andExpect(status().isOk())
                .andExpect(jsonPath("$.interview").value(nullValue())).andExpect(jsonPath("$.interviewRound").value(2))
                .andExpect(jsonPath("$.pastInterviews[0].stageName").value("Entretien RH"))
                .andExpect(jsonPath("$.pastInterviews[0].durationMinutes").value(45));
        call(get("/api/v1/applications/me"), application.getCandidateId(), "CANDIDATE", null)
                .andExpect(jsonPath("$[0].pastInterviews.length()").value(1))
                .andExpect(jsonPath("$[0].pastInterviews[0].stageName").value(nullValue()));

        Application second = reload(application);
        second.setInterview(held());
        applications.save(second);
        call(put(mine), member, "RECRUITER", evaluation.formatted(standard)).andExpect(status().isBadRequest());
        call(put(mine), member, "RECRUITER", evaluation.formatted("\"Java\":5,\"SQL\":2")).andExpect(status().isOk())
                .andExpect(jsonPath("$.round").value(2));

        String summary = "/api/v1/applications/" + application.getId() + "/evaluations";
        call(get(summary), member, "RECRUITER", null).andExpect(jsonPath("$.round").value(2)).andExpect(jsonPath("$.count").value(1))
                .andExpect(jsonPath("$.criteria.length()").value(2)).andExpect(jsonPath("$.overallAverage").value(3.5));
        call(get(summary).param("round", "1"), member, "RECRUITER", null).andExpect(jsonPath("$.criteria.length()").value(4))
                .andExpect(jsonPath("$.criteria[?(@.key == 'MOTIVATION')].label").value("Motivation"))
                .andExpect(jsonPath("$.overallAverage").value(4.0));
    }

    @Test
    void anInterviewStillAheadBlocksTheNextRoundUntilItIsCancelled() throws Exception {
        List<UUID> stages = fourStages("");
        Interview ahead = held();
        ahead.setScheduledAt(Instant.now().plus(Duration.ofDays(1)));
        Application application = applications.save(application(ApplicationStatus.INTERVIEW).stageId(stages.get(2)).interview(ahead).build());

        moveTo(application, stages.get(3), "").andExpect(status().isConflict());
        call(delete("/api/v1/applications/" + application.getId() + "/interview"), member, "RECRUITER", null).andExpect(status().isOk());
        moveTo(application, stages.get(3), "").andExpect(status().isOk()).andExpect(jsonPath("$.interviewRound").value(1))
                .andExpect(jsonPath("$.interview").value(nullValue()));
    }

    @Test
    void aCandidateRejectedBeforeTheInterviewStaysAnonymous() throws Exception {
        Application early = application(ApplicationStatus.IN_REVIEW).anonymous(true).coverLetter("Signée Ana").build();
        Application late = application(ApplicationStatus.INTERVIEW).anonymous(true).build();
        late.getStatusHistory().add(new StatusHistoryEntry(ApplicationStatus.INTERVIEW, Instant.now(), member));
        applications.saveAll(List.of(early, late));

        for (Application application : List.of(early, late)) {
            call(patch("/api/v1/applications/" + application.getId() + "/status"), member, "RECRUITER",
                    "{\"status\":\"REJECTED\",\"rejectionReason\":\"EXPERIENCE\"}").andExpect(status().isOk())
                    .andExpect(jsonPath("$.anonymous").value(application == early));
        }
        assertThat(applications.hiddenCandidates(company)).containsExactly(early.getCandidateId());
    }

    @Test
    void aBulkMoveReportsWhatCouldNotMove() throws Exception {
        Application first = save(ApplicationStatus.RECEIVED);
        Application hidden = applications.save(application(ApplicationStatus.IN_REVIEW).anonymous(true).build());
        Application decided = save(ApplicationStatus.ACCEPTED);
        Application foreign = applications.save(application(ApplicationStatus.RECEIVED).companyId(UUID.randomUUID()).build());
        stubName(first.getCandidateId(), "Ana", "Ben");
        stubName(hidden.getCandidateId(), "Secret", "Nom");
        String ids = String.join(",", List.of(first, hidden, decided, foreign).stream().map(a -> "\"" + a.getId() + "\"").toList());
        String body = "{\"applicationIds\":[" + ids + "],\"status\":\"REJECTED\",\"rejectionReason\":\"POSITION_FILLED\","
                + "\"message\":\"Bonjour {prenom}, merci pour {offre}\"}";

        call(post("/api/v1/applications/bulk/moves"), member, "RECRUITER", body).andExpect(status().isOk())
                .andExpect(jsonPath("$.updated.length()").value(2)).andExpect(jsonPath("$.failed.length()").value(2))
                .andExpect(jsonPath("$.failed[1].error").value("Candidature introuvable"));

        assertThat(reload(first).getStatusHistory().getLast().getMessage()).isEqualTo("Bonjour Ana, merci pour Dev Java");
        assertThat(reload(hidden).getStatusHistory().getLast().getMessage()).isEqualTo("Bonjour, merci pour Dev Java");
        assertThat(reload(decided).getStatus()).isEqualTo(ApplicationStatus.ACCEPTED);
        assertThat(reload(foreign).getStatus()).isEqualTo(ApplicationStatus.RECEIVED);
        call(post("/api/v1/applications/bulk/moves"), first.getCandidateId(), "CANDIDATE", body).andExpect(status().isForbidden());
    }

    @Test
    void aPassedTestMovesTheCandidateForwardOnlyWhenARuleSaysSo() throws Exception {
        Application application = save(ApplicationStatus.RECEIVED);
        Application rejected = save(ApplicationStatus.REJECTED);
        stubName(application.getCandidateId(), "Ana", "Ben");
        passTest(application);
        assertThat(reload(application).getStatus()).isEqualTo(ApplicationStatus.RECEIVED);

        List<UUID> stages = fourStages("{\"trigger\":\"TEST_PASSED\",\"targetStage\":2,\"message\":\"Bravo {prenom}\"}");
        passTest(application);
        Application moved = reload(application);
        assertThat(moved.getStatus()).isEqualTo(ApplicationStatus.INTERVIEW);
        assertThat(moved.getStageId()).isEqualTo(stages.get(2));
        assertThat(moved.getStatusHistory().getLast().getMessage()).isEqualTo("Bravo Ana");
        assertThat(moved.getStatusHistory().getLast().getChangedBy()).isNull();

        moveTo(application, stages.get(3), "").andExpect(status().isOk());
        passTest(application); // never backwards
        assertThat(reload(application).getStageId()).isEqualTo(stages.get(3));
        passTest(rejected);
        assertThat(reload(rejected).getStatus()).isEqualTo(ApplicationStatus.REJECTED);

        call(post("/internal/v1/applications/test-passed"), member, "RECRUITER",
                "{\"candidateId\":\"%s\",\"jobId\":\"%s\"}".formatted(application.getCandidateId(), job)).andExpect(status().isForbidden());
    }

    private void passTest(Application application) throws Exception {
        call(post("/internal/v1/applications/test-passed"), service, "SERVICE",
                "{\"candidateId\":\"%s\",\"jobId\":\"%s\"}".formatted(application.getCandidateId(), job)).andExpect(status().isNoContent());
    }

    @Test
    void goodAnswersMoveTheCandidateForwardAndWrongOnesDoNot() throws Exception {
        UUID question = UUID.randomUUID();
        FakeServices.on("GET /internal/v1/jobs/" + job, 200, ("{\"id\":\"%s\",\"companyId\":\"%s\",\"title\":\"Dev\",\"status\":\"PUBLISHED\","
                + "\"screeningQuestions\":[{\"id\":\"%s\",\"text\":\"Permis ?\",\"type\":\"YES_NO\",\"required\":true,\"expectedAnswer\":\"YES\"}]}")
                .formatted(job, company, question));
        fourStages("{\"trigger\":\"SCREENING_PASSED\",\"targetStage\":1}");
        for (String answer : List.of("YES", "NO")) {
            UUID candidate = UUID.randomUUID();
            stubReadiness(candidate, true, true, null);
            call(post("/api/v1/applications"), candidate, "CANDIDATE",
                    "{\"jobId\":\"%s\",\"answers\":[{\"questionId\":\"%s\",\"answer\":\"%s\"}]}".formatted(job, question, answer))
                    .andExpect(status().isCreated())
                    .andExpect(jsonPath("$.status").value(answer.equals("YES") ? "IN_REVIEW" : "RECEIVED"));
        }
    }
}
