package com.smartrecruit.job.controller;

import com.jayway.jsonpath.JsonPath;
import com.smartrecruit.job.model.JobStatus;
import com.smartrecruit.job.model.TechnicalTest;
import com.smartrecruit.job.model.TestAttempt;
import com.smartrecruit.job.repository.SkillBadgeRepository;
import com.smartrecruit.job.repository.TechnicalTestRepository;
import com.smartrecruit.job.repository.TestAttemptRepository;
import com.smartrecruit.job.support.JobApiTest;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import java.util.stream.Collectors;
import java.util.stream.IntStream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.contains;
import static org.hamcrest.Matchers.empty;
import static org.hamcrest.Matchers.nullValue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** Timed technical tests (BE-JOB-11) and the badge they earn (BE-JOB-12). */
class TechnicalTestIntegrationTest extends JobApiTest {

    private static final String APPLIED = "/internal/v1/applications/applied";
    private static final String TEST = """
            {"durationMinutes": 20, "passScore": 60, "skill": " Java ", "questions": [
              {"text": "Mot-clé d'une constante ?", "options": ["final", "const"], "correct": 0},
              {"text": "Collection sans doublon ?", "options": ["List", "Set", "Queue"], "correct": 1},
              {"text": "Port HTTP par défaut ?", "options": ["21", "80"], "correct": 1}]}""";

    @Autowired
    private TechnicalTestRepository tests;
    @Autowired
    private TestAttemptRepository attempts;
    @Autowired
    private SkillBadgeRepository badges;

    private final UUID recruiter = UUID.randomUUID();
    private final UUID rival = UUID.randomUUID();
    private final UUID candidate = UUID.randomUUID();
    private final UUID companyId = UUID.randomUUID();
    private UUID jobId;

    @BeforeEach
    void offerOfACompanyWithARival() {
        attempts.deleteAll();
        tests.deleteAll();
        badges.deleteAll();
        memberOf(recruiter, companyId, "Acme");
        memberOf(rival, UUID.randomUUID(), "Globex");
        jobId = saveJob(companyId, "Développeur Java", JobStatus.PUBLISHED).getId();
        BACKENDS.respond(APPLIED, 200, "{\"applied\": true}");
    }

    private ResultActions call(MockHttpServletRequestBuilder request, UUID account, String role, String body) throws Exception {
        return mockMvc.perform(request.with(as(account, role)).contentType(MediaType.APPLICATION_JSON).content(body));
    }

    private ResultActions define(UUID account, String body) throws Exception {
        return call(put("/api/v1/jobs/" + jobId + "/test"), account, "RECRUITER", body);
    }

    private ResultActions start(UUID account) throws Exception {
        return call(post("/api/v1/jobs/" + jobId + "/test/start"), account, "CANDIDATE", "");
    }

    private ResultActions submit(UUID account, String answers) throws Exception {
        return call(post("/api/v1/jobs/" + jobId + "/test/submit"), account, "CANDIDATE", "{\"answers\": " + answers + "}");
    }

    private ResultActions results(UUID account) throws Exception {
        return mockMvc.perform(get("/api/v1/jobs/" + jobId + "/test/results").with(as(account, "RECRUITER")));
    }

    private ResultActions mine(UUID account) throws Exception {
        return mockMvc.perform(get("/api/v1/jobs/tests/me").param("jobIds", jobId.toString(), UUID.randomUUID().toString())
                .with(as(account, "CANDIDATE")));
    }

    /** Answers to the questions in order; a negative index leaves the question out. */
    private String answers(int... chosen) {
        List<TechnicalTest.Question> questions = tests.findById(jobId).orElseThrow().getQuestions();
        return IntStream.range(0, chosen.length).filter(i -> chosen[i] >= 0)
                .mapToObj(i -> "\"%s\": %d".formatted(questions.get(i).id(), chosen[i])).collect(Collectors.joining(",", "{", "}"));
    }

    private void endedAgo(Duration delay) {
        TestAttempt attempt = attempts.findByJobIdAndCandidateId(jobId, candidate).orElseThrow();
        attempt.setExpiresAt(Instant.now().minus(delay));
        attempts.save(attempt);
    }

    // --- hiring team

    @Test
    void theTeamDefinesReadsReplacesAndDeletesItsTest() throws Exception {
        define(recruiter, TEST).andExpect(status().isOk());
        mockMvc.perform(get("/api/v1/jobs/" + jobId + "/test").with(as(recruiter, "RECRUITER"))).andExpect(status().isOk())
                .andExpect(jsonPath("$.durationMinutes").value(20)).andExpect(jsonPath("$.skill").value("Java"))
                .andExpect(jsonPath("$.questions[*].correct", contains(0, 1, 1)));

        define(recruiter, """
                {"durationMinutes": 5, "passScore": 0, "skill": " ", "questions": [{"text": "Q", "options": ["a", "b"], "correct": 1}]}""")
                .andExpect(status().isOk()).andExpect(jsonPath("$.skill").value(nullValue()))
                .andExpect(jsonPath("$.questions.length()").value(1));
        assertThat(tests.count()).isEqualTo(1);

        call(delete("/api/v1/jobs/" + jobId + "/test"), recruiter, "RECRUITER", "").andExpect(status().isNoContent());
        mockMvc.perform(get("/api/v1/jobs/" + jobId + "/test").with(as(recruiter, "RECRUITER"))).andExpect(status().isNotFound());
        results(recruiter).andExpect(status().isOk()).andExpect(jsonPath("$", empty()));
    }

    @Test
    void codeInTheQuestionsAndAnswersIsKept() throws Exception {
        define(recruiter, """
                {"durationMinutes": 5, "passScore": 0, "questions": [
                  {"text": "Que contient List<String> ?", "options": ["Map<String, List<Integer>>", "a &lt b && c", "<b>x</b>"], "correct": 0}]}""")
                .andExpect(status().isOk());

        start(candidate).andExpect(status().isOk())
                .andExpect(jsonPath("$.questions[0].text").value("Que contient List<String> ?"))
                .andExpect(jsonPath("$.questions[0].options", contains("Map<String, List<Integer>>", "a &lt b && c", "<b>x</b>")));
    }

    @Test
    void anotherCompanyCanNeitherReadNorChangeTheTestNorItsResults() throws Exception {
        define(recruiter, TEST).andExpect(status().isOk());

        define(rival, TEST.replace("20", "1")).andExpect(status().isForbidden());
        mockMvc.perform(get("/api/v1/jobs/" + jobId + "/test").with(as(rival, "RECRUITER"))).andExpect(status().isForbidden())
                .andExpect(jsonPath("$.questions").doesNotExist());
        call(delete("/api/v1/jobs/" + jobId + "/test"), rival, "RECRUITER", "").andExpect(status().isForbidden());
        results(rival).andExpect(status().isForbidden());
        results(UUID.randomUUID()).andExpect(status().isForbidden());

        assertThat(tests.findById(jobId).orElseThrow().getDurationMinutes()).isEqualTo(20);
    }

    @Test
    void candidatesCannotUseTheEndpointsOfTheTeamNorTheOppositeWay() throws Exception {
        define(recruiter, TEST).andExpect(status().isOk());

        call(put("/api/v1/jobs/" + jobId + "/test"), candidate, "CANDIDATE", TEST).andExpect(status().isForbidden());
        mockMvc.perform(get("/api/v1/jobs/" + jobId + "/test").with(as(candidate, "CANDIDATE"))).andExpect(status().isForbidden());
        mockMvc.perform(get("/api/v1/jobs/" + jobId + "/test/results").with(as(candidate, "CANDIDATE"))).andExpect(status().isForbidden());
        call(delete("/api/v1/jobs/" + jobId + "/test"), candidate, "CANDIDATE", "").andExpect(status().isForbidden());
        call(post("/api/v1/jobs/" + jobId + "/test/start"), recruiter, "RECRUITER", "").andExpect(status().isForbidden());
        assertThat(attempts.count()).isZero();
    }

    @Test
    void invalidTestsGet400() throws Exception {
        String template = "{\"durationMinutes\": %s, \"passScore\": %s, \"questions\": [%s]}";
        String question = "{\"text\": \"Q\", \"options\": [\"a\", \"b\"], \"correct\": 0}";
        for (String body : List.of("{}", template.formatted(0, 50, question), template.formatted(181, 50, question),
                template.formatted(10, 101, question), template.formatted(10, -1, question), template.formatted(10, 50, ""),
                template.formatted(10, 50, "null"),
                template.formatted(10, 50, String.join(",", java.util.Collections.nCopies(31, question))),
                template.formatted(10, 50, "{\"text\": \" \", \"options\": [\"a\", \"b\"], \"correct\": 0}"),
                template.formatted(10, 50, "{\"text\": \"Q\", \"options\": [\"a\"], \"correct\": 0}"),
                template.formatted(10, 50, "{\"text\": \"Q\", \"options\": [\"a\", \" \"], \"correct\": 0}"),
                template.formatted(10, 50, "{\"text\": \"Q\", \"correct\": 0}"),
                template.formatted(10, 50, "{\"text\": \"Q\", \"options\": [\"a\", \"b\"]}"),
                template.formatted(10, 50, "{\"text\": \"Q\", \"options\": [\"a\", \"b\"], \"correct\": 2}"),
                template.formatted(10, 50, "{\"text\": \"Q\", \"options\": [\"a\", \"b\"], \"correct\": -1}"))) {
            define(recruiter, body).andExpect(status().isBadRequest()).andExpect(jsonPath("$.fieldErrors").isNotEmpty());
        }
        assertThat(tests.count()).isZero();
    }

    @Test
    void theTestOfAnUnknownOfferGets404() throws Exception {
        call(put("/api/v1/jobs/" + UUID.randomUUID() + "/test"), recruiter, "RECRUITER", TEST).andExpect(status().isNotFound());
    }

    @Test
    void theTestIsFrozenOnceACandidateStartedIt() throws Exception {
        define(recruiter, TEST).andExpect(status().isOk());
        start(candidate).andExpect(status().isOk());

        define(recruiter, TEST).andExpect(status().isConflict());
        call(delete("/api/v1/jobs/" + jobId + "/test"), recruiter, "RECRUITER", "").andExpect(status().isConflict());
        assertThat(tests.existsById(jobId)).isTrue();
    }

    // --- candidate

    @Test
    void aCandidateNeverReceivesTheRightAnswers() throws Exception {
        define(recruiter, TEST).andExpect(status().isOk());

        String before = mine(candidate).andReturn().getResponse().getContentAsString();
        String running = start(candidate).andExpect(status().isOk())
                .andExpect(jsonPath("$.questions.length()").value(3))
                .andExpect(jsonPath("$.questions[1].options", contains("List", "Set", "Queue")))
                .andReturn().getResponse().getContentAsString();
        String graded = submit(candidate, answers(1, 0, 0)).andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        String offer = mockMvc.perform(get("/api/v1/jobs/" + jobId).with(as(candidate, "CANDIDATE")))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();

        assertThat(List.of(before, running, graded, offer)).allSatisfy(body -> assertThat(body).doesNotContain("correct"));
        assertThat(JsonPath.<List<java.util.Map<String, Object>>>read(running, "$.questions"))
                .allSatisfy(question -> assertThat(question).containsOnlyKeys("id", "text", "options"));
    }

    @Test
    void startingAgainReturnsTheSameQuestionsWithoutMoreTime() throws Exception {
        define(recruiter, TEST).andExpect(status().isOk());
        start(candidate).andExpect(status().isOk());
        Instant end = attempts.findByJobIdAndCandidateId(jobId, candidate).orElseThrow().getExpiresAt();
        assertThat(Duration.between(Instant.now(), end)).isBetween(Duration.ofMinutes(19), Duration.ofMinutes(20));

        start(candidate).andExpect(status().isOk());
        assertThat(attempts.findAll()).singleElement().satisfies(attempt -> assertThat(attempt.getExpiresAt()).isEqualTo(end));
        mine(candidate).andExpect(jsonPath("$[0].state").value("IN_PROGRESS")).andExpect(jsonPath("$[0].score").value(nullValue()));
    }

    @Test
    void onlyApplicantsMayStart() throws Exception {
        start(candidate).andExpect(status().isNotFound());
        define(recruiter, TEST).andExpect(status().isOk());

        BACKENDS.respond(APPLIED, 200, "{\"applied\": false}");
        start(candidate).andExpect(status().isForbidden());
        BACKENDS.respond(APPLIED, 503, "");
        start(candidate).andExpect(status().isServiceUnavailable());

        assertThat(attempts.count()).isZero();
        assertThat(BACKENDS.callsTo(APPLIED).getFirst().query()).isEqualTo("candidateId=%s&jobId=%s".formatted(candidate, jobId));
    }

    @Test
    void aPassedTestIsGradedOnceAndEarnsTheBadge() throws Exception {
        define(recruiter, TEST).andExpect(status().isOk());
        start(candidate).andExpect(status().isOk());

        // Two right answers out of three, the third left out.
        submit(candidate, answers(0, 1, -1)).andExpect(status().isOk())
                .andExpect(jsonPath("$.state").value("SUBMITTED")).andExpect(jsonPath("$.score").value(67));
        submit(candidate, answers(0, 1, 1)).andExpect(status().isConflict());
        start(candidate).andExpect(status().isConflict());

        results(recruiter).andExpect(jsonPath("$.length()").value(1))
                .andExpect(jsonPath("$[0].candidateId").value(candidate.toString()))
                .andExpect(jsonPath("$[0].score").value(67)).andExpect(jsonPath("$[0].passed").value(true))
                .andExpect(jsonPath("$[0].submittedAt").isNotEmpty());
        mockMvc.perform(get("/api/v1/jobs/badges/me").with(as(candidate, "CANDIDATE")))
                .andExpect(jsonPath("$[*].skill", contains("Java")));
        mockMvc.perform(get("/api/v1/jobs/badges/candidates/" + candidate).with(as(recruiter, "RECRUITER")))
                .andExpect(jsonPath("$[0].score").value(67));
        mockMvc.perform(get("/api/v1/jobs/badges/candidates/" + candidate).with(as(UUID.randomUUID(), "CANDIDATE")))
                .andExpect(status().isForbidden());
    }

    @Test
    void aFailedTestEarnsNoBadge() throws Exception {
        define(recruiter, TEST).andExpect(status().isOk());
        start(candidate).andExpect(status().isOk());
        submit(candidate, "{}").andExpect(status().isOk()).andExpect(jsonPath("$.score").value(0));

        results(recruiter).andExpect(jsonPath("$[0].passed").value(false));
        assertThat(badges.count()).isZero();
    }

    @Test
    void answersAreRefusedWithoutAStartWithoutABodyOrTooLate() throws Exception {
        define(recruiter, TEST).andExpect(status().isOk());
        submit(candidate, answers(0, 1, 1)).andExpect(status().isConflict());
        start(candidate).andExpect(status().isOk());
        submit(candidate, "null").andExpect(status().isBadRequest());
        submit(candidate, "{\"pas-un-id\": 1}").andExpect(status().isBadRequest());

        endedAgo(Duration.ofMinutes(1));
        submit(candidate, answers(0, 1, 1)).andExpect(status().isConflict());
        start(candidate).andExpect(status().isConflict());
        mine(candidate).andExpect(jsonPath("$[0].state").value("EXPIRED"));
        results(recruiter).andExpect(jsonPath("$[0].state").value("EXPIRED"))
                .andExpect(jsonPath("$[0].score").value(nullValue())).andExpect(jsonPath("$[0].passed").value(false));
    }

    @Test
    void answersSentAtTheLastSecondAreAccepted() throws Exception {
        define(recruiter, TEST).andExpect(status().isOk());
        start(candidate).andExpect(status().isOk());
        endedAgo(Duration.ofMillis(200));

        submit(candidate, answers(0, 1, 1)).andExpect(status().isOk()).andExpect(jsonPath("$.score").value(100));
    }

    @Test
    void aCandidateOnlySeesTheirOwnAttempts() throws Exception {
        define(recruiter, TEST).andExpect(status().isOk());
        start(candidate).andExpect(status().isOk());

        mine(UUID.randomUUID()).andExpect(status().isOk()).andExpect(jsonPath("$.length()").value(1))
                .andExpect(jsonPath("$[0].state").value("NOT_STARTED"))
                .andExpect(jsonPath("$[0].questionCount").value(3)).andExpect(jsonPath("$[0].expiresAt").value(nullValue()));
        mockMvc.perform(get("/api/v1/jobs/tests/me").with(as(candidate, "CANDIDATE"))
                        .param("jobIds", IntStream.range(0, 101).mapToObj(i -> UUID.randomUUID().toString()).toArray(String[]::new)))
                .andExpect(status().isBadRequest());
    }

    /** BE-PIPE-04: only a passed test is reported, and a failing application-service does not lose the score. */
    @Test
    void aPassedTestIsReportedToThePipeline() throws Exception {
        define(recruiter, TEST).andExpect(status().isOk());
        UUID failing = UUID.randomUUID();
        start(failing).andExpect(status().isOk());
        submit(failing, "{}").andExpect(status().isOk());
        start(candidate).andExpect(status().isOk());
        submit(candidate, answers(0, 1, 1)).andExpect(status().isOk()).andExpect(jsonPath("$.score").value(100));

        assertThat(BACKENDS.awaitCallsTo("/internal/v1/applications/test-passed", 1)).singleElement()
                .satisfies(call -> assertThat(call.body()).contains(candidate.toString(), jobId.toString()));
    }
}
