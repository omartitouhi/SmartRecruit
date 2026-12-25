package com.smartrecruit.job.controller;

import com.jayway.jsonpath.JsonPath;
import com.smartrecruit.job.model.CodingExercise;
import com.smartrecruit.job.model.JobStatus;
import com.smartrecruit.job.model.TestAttempt;
import com.smartrecruit.job.repository.SkillBadgeRepository;
import com.smartrecruit.job.repository.TechnicalTestRepository;
import com.smartrecruit.job.repository.TestAttemptRepository;
import com.smartrecruit.job.service.CodeGradingService;
import com.smartrecruit.job.support.JobApiTest;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.contains;
import static org.hamcrest.Matchers.empty;
import static org.hamcrest.Matchers.nullValue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** Coding exercises of a technical test (BE-CODE-02) and their grading (BE-CODE-03); code-runner is faked. */
class CodingExerciseIntegrationTest extends JobApiTest {

    private static final String APPLIED = "/internal/v1/applications/applied";
    private static final String EXERCISE = """
            {"title": "Somme", "statement": "Lisez List<int> && affichez a < b", "points": 3, "languages": ["PYTHON", "SQL"],
             "starters": {"PYTHON": "a = [x<y>z]\\n", "PHP": "<?php"},
             "cases": [{"input": "1 2", "expected": "3", "hidden": false},
                       {"input": "40 2", "expected": "42-secret", "hidden": true},
                       {"input": "0 0", "expected": "0", "hidden": true}]}""";
    private static final String TEST = """
            {"durationMinutes": 20, "passScore": 60, "skill": "Python", "questions": [
              {"text": "Q", "options": ["a", "b"], "correct": 0}], "exercises": [%s]}""";

    @DynamicPropertySource
    static void codeRunner(DynamicPropertyRegistry registry) {
        registry.add("services.code-runner-uri", BACKENDS::uri);
    }

    @Autowired
    private TechnicalTestRepository tests;
    @Autowired
    private TestAttemptRepository attempts;
    @Autowired
    private SkillBadgeRepository badges;
    @Autowired
    private CodeGradingService grading;

    private final UUID recruiter = UUID.randomUUID();
    private final UUID rival = UUID.randomUUID();
    private final UUID candidate = UUID.randomUUID();
    private UUID jobId;

    @BeforeEach
    void offerWithACodingTest() throws Exception {
        attempts.deleteAll();
        tests.deleteAll();
        badges.deleteAll();
        UUID companyId = UUID.randomUUID();
        memberOf(recruiter, companyId, "Acme");
        memberOf(rival, UUID.randomUUID(), "Globex");
        jobId = saveJob(companyId, "Développeur Python", JobStatus.PUBLISHED).getId();
        BACKENDS.respond(APPLIED, 200, "{\"applied\": true}");
        define(TEST.formatted(EXERCISE)).andExpect(status().isOk());
    }

    private ResultActions call(MockHttpServletRequestBuilder request, UUID account, String role, String body) throws Exception {
        return mockMvc.perform(request.with(as(account, role)).contentType(MediaType.APPLICATION_JSON).content(body));
    }

    private ResultActions define(String body) throws Exception {
        return call(put("/api/v1/jobs/" + jobId + "/test"), recruiter, "RECRUITER", body);
    }

    private ResultActions candidate(String action, String body) throws Exception {
        return call(post("/api/v1/jobs/" + jobId + "/test/" + action), candidate, "CANDIDATE", body);
    }

    private ResultActions mine() throws Exception {
        return mockMvc.perform(get("/api/v1/jobs/tests/me").param("jobIds", jobId.toString()).with(as(candidate, "CANDIDATE")));
    }

    private ResultActions review(UUID account) throws Exception {
        return mockMvc.perform(get("/api/v1/jobs/" + jobId + "/test/results/" + candidate).with(as(account, "RECRUITER")));
    }

    private CodingExercise exercise() {
        return tests.findById(jobId).orElseThrow().getExercises().getFirst();
    }

    private String answer(String language, String code) {
        return "{\"exerciseId\": \"%s\", \"language\": \"%s\", \"code\": \"%s\"}".formatted(exercise().id(), language, code);
    }

    private String submission(String code) {
        String right = tests.findById(jobId).orElseThrow().getQuestions().stream()
                .map(q -> "\"%s\": 0".formatted(q.id())).findFirst().orElse("");
        return "{\"answers\": {%s}, \"code\": [%s]}".formatted(right, code);
    }

    private static String ran(String status, String stdout, String stderr) {
        return "{\"status\": \"%s\", \"stdout\": \"%s\", \"stderr\": \"%s\", \"durationMs\": 12}".formatted(status, stdout, stderr);
    }

    private void runnerAnswers(String... results) {
        BACKENDS.respond("/run", 200, "[" + String.join(",", results) + "]");
    }

    @Test
    void theTeamReadsBackItsExerciseWithItsCodeUntouched() throws Exception {
        mockMvc.perform(get("/api/v1/jobs/" + jobId + "/test").with(as(recruiter, "RECRUITER"))).andExpect(status().isOk())
                .andExpect(jsonPath("$.exercises[0].statement").value("Lisez List<int> && affichez a < b"))
                .andExpect(jsonPath("$.exercises[0].starters.PYTHON").value("a = [x<y>z]\n"))
                // PHP is not offered: its starter is dropped.
                .andExpect(jsonPath("$.exercises[0].starters.PHP").doesNotExist())
                .andExpect(jsonPath("$.exercises[0].cases[*].hidden", contains(false, true, true)));
    }

    @Test
    void aTestMayHoldExercisesOnly() throws Exception {
        define("{\"durationMinutes\": 20, \"passScore\": 60, \"exercises\": [%s]}".formatted(EXERCISE))
                .andExpect(status().isOk()).andExpect(jsonPath("$.questions", empty()));
    }

    @Test
    void invalidExercisesGet400() throws Exception {
        String visible = "{\"input\": \"\", \"expected\": \"1\", \"hidden\": false}";
        for (String exercise : List.of("null", "{}", EXERCISE.replace("\"Somme\"", "\" \""), EXERCISE.replace("\"points\": 3", "\"points\": 21"),
                EXERCISE.replace("[\"PYTHON\", \"SQL\"]", "[]"), EXERCISE.replace("SQL", "COBOL"),
                EXERCISE.replace("true", "false"), EXERCISE.replace("\"expected\": \"0\"", "\"expected\": null"),
                EXERCISE.replace("\"cases\": [", "\"cases\": [" + (visible + ",").repeat(5)))) {
            define(TEST.formatted(exercise)).andExpect(status().isBadRequest());
        }
        define("{\"durationMinutes\": 20, \"passScore\": 60}").andExpect(status().isBadRequest());
    }

    @Test
    void aCandidateNeverReceivesTheHiddenCases() throws Exception {
        runnerAnswers(ran("OK", "3\\n", ""));
        mine().andExpect(jsonPath("$[0].exerciseCount").value(1)).andExpect(jsonPath("$[0].questionCount").value(1));
        String started = candidate("start", "").andExpect(status().isOk())
                .andExpect(jsonPath("$.exercises[0].examples.length()").value(1))
                .andExpect(jsonPath("$.exercises[0].hiddenCount").value(2))
                .andReturn().getResponse().getContentAsString();
        String ran = candidate("run", "{\"answer\": %s}".formatted(answer("PYTHON", "print(3)"))).andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();

        assertThat(started + ran).doesNotContain("secret", "40 2");
        assertThat(BACKENDS.callsTo("/run").getFirst().body()).doesNotContain("40 2");
    }

    @Test
    void resumingGivesBackTheVerySameEnd() throws Exception {
        String first = candidate("start", "").andReturn().getResponse().getContentAsString();
        candidate("start", "").andExpect(status().isOk())
                .andExpect(jsonPath("$.expiresAt").value(JsonPath.<String>read(first, "$.expiresAt")));
    }

    @Test
    void codeRunsOnTheExamplesOrOnTheCandidatesOwnInput() throws Exception {
        candidate("run", "{\"answer\": %s}".formatted(answer("PYTHON", "x"))).andExpect(status().isConflict());
        candidate("start", "").andExpect(status().isOk());

        runnerAnswers(ran("OK", "3  \\n\\n", ""));
        candidate("run", "{\"answer\": %s}".formatted(answer("PYTHON", "print(a<b>c)"))).andExpect(status().isOk())
                .andExpect(jsonPath("$[0].passed").value(true)).andExpect(jsonPath("$[0].durationMs").value(12));
        assertThat(JsonPath.<String>read(BACKENDS.callsTo("/run").getFirst().body(), "$.code")).isEqualTo("print(a<b>c)");
        runnerAnswers(ran("OK", " 3", ""));
        candidate("run", "{\"answer\": %s}".formatted(answer("PYTHON", "x"))).andExpect(jsonPath("$[0].passed").value(false));
        runnerAnswers(ran("ERROR", "3", "NameError"));
        candidate("run", "{\"answer\": %s}".formatted(answer("PYTHON", "x"))).andExpect(jsonPath("$[0].passed").value(false))
                .andExpect(jsonPath("$[0].stderr").value("NameError"));
        candidate("run", "{\"answer\": %s, \"input\": \"5 5\"}".formatted(answer("PYTHON", "x")))
                .andExpect(status().isOk()).andExpect(jsonPath("$[0].passed").value(nullValue()));
        assertThat(BACKENDS.callsTo("/run").getLast().body()).contains("5 5");

        candidate("run", "{\"answer\": %s}".formatted(answer("PHP", "x"))).andExpect(status().isBadRequest());
        candidate("run", "{\"answer\": %s}".formatted(answer("PYTHON", "x").replace(exercise().id().toString(), UUID.randomUUID().toString())))
                .andExpect(status().isNotFound());
        BACKENDS.respond("/run", 503, "");
        candidate("run", "{\"answer\": %s}".formatted(answer("PYTHON", "x"))).andExpect(status().isServiceUnavailable());
    }

    @Test
    void theHiddenCasesMakeTheScoreAndTheTeamReadsTheCode() throws Exception {
        candidate("start", "").andExpect(status().isOk());
        runnerAnswers(ran("OK", "42-secret\\n", ""), ran("ERROR", "", "ZeroDivisionError"));
        candidate("submit", submission(answer("PYTHON", "a<b"))).andExpect(status().isOk())
                .andExpect(jsonPath("$.state").value("GRADING")).andExpect(jsonPath("$.score").value(nullValue()));
        finishBackgroundTasks();

        // 1 question out of 1, and half of the 3 points: 2.5 out of 4.
        mine().andExpect(jsonPath("$[0].state").value("SUBMITTED")).andExpect(jsonPath("$[0].score").value(63));
        review(recruiter).andExpect(status().isOk())
                .andExpect(jsonPath("$[0].code").value("a<b")).andExpect(jsonPath("$[0].language").value("PYTHON"))
                .andExpect(jsonPath("$[0].cases[*].verdict", contains("PASSED", "ERROR")))
                .andExpect(jsonPath("$[0].cases[1].output").value("ZeroDivisionError"))
                .andExpect(jsonPath("$[0].cases[0].expected").value("42-secret"));
        assertThat(badges.count()).isEqualTo(1);
        // BE-PIPE-04: the pipeline hears of it once the code is graded.
        assertThat(BACKENDS.awaitCallsTo("/internal/v1/applications/test-passed", 1)).hasSize(1);
        review(rival).andExpect(status().isForbidden());
        mockMvc.perform(get("/api/v1/jobs/" + jobId + "/test/results/" + UUID.randomUUID()).with(as(recruiter, "RECRUITER")))
                .andExpect(status().isNotFound());
        mockMvc.perform(get("/internal/v1/candidates/" + candidate + "/export").with(as(new UUID(0, 0), "SERVICE")))
                .andExpect(jsonPath("$.technicalTests[0].code[0].code").value("a<b"));
    }

    @Test
    void anExerciseLeftOutEarnsNothing() throws Exception {
        candidate("start", "").andExpect(status().isOk());
        candidate("submit", submission(answer("PYTHON", " \\n"))).andExpect(status().isOk());
        finishBackgroundTasks();

        mine().andExpect(jsonPath("$[0].score").value(25));
        assertThat(BACKENDS.callsTo("/run")).isEmpty();
        review(recruiter).andExpect(jsonPath("$[0].code").value(nullValue())).andExpect(jsonPath("$[0].cases", empty()));
    }

    @Test
    void anOutageOfTheRunnerNeverCostsPoints() throws Exception {
        candidate("start", "").andExpect(status().isOk());
        BACKENDS.respond("/run", 503, "");
        candidate("submit", submission(answer("SQL", "SELECT 1"))).andExpect(status().isOk());
        finishBackgroundTasks();
        mine().andExpect(jsonPath("$[0].state").value("GRADING"));
        review(recruiter).andExpect(jsonPath("$[0].code").value("SELECT 1")).andExpect(jsonPath("$[0].cases", empty()));
        candidate("submit", submission(answer("SQL", "SELECT 2"))).andExpect(status().isConflict());

        runnerAnswers(ran("OK", "42-secret", ""), ran("OK", "0", ""));
        grading.retryAbandoned();
        mine().andExpect(jsonPath("$[0].state").value("GRADING")); // still someone's work
        TestAttempt attempt = attempts.findByJobIdAndCandidateId(jobId, candidate).orElseThrow();
        attempt.setSubmittedAt(Instant.now().minus(Duration.ofMinutes(10)));
        attempts.save(attempt);
        grading.retryAbandoned();
        grading.retryAbandoned();
        mine().andExpect(jsonPath("$[0].state").value("SUBMITTED")).andExpect(jsonPath("$[0].score").value(100));
    }

    @Test
    void onlyTheTeamMayRunCodeOutsideATest() throws Exception {
        runnerAnswers(ran("OK", "1", ""), ran("TIMEOUT", "", ""));
        String body = "{\"language\": \"PYTHON\", \"code\": \"print(1)\", \"inputs\": [\"\", \"x\"]}";
        call(post("/api/v1/jobs/tests/try"), recruiter, "RECRUITER", body).andExpect(status().isOk())
                .andExpect(jsonPath("$[*].status", contains("OK", "TIMEOUT")));
        call(post("/api/v1/jobs/tests/try"), candidate, "CANDIDATE", body).andExpect(status().isForbidden());
        call(post("/api/v1/jobs/tests/try"), UUID.randomUUID(), "RECRUITER", body).andExpect(status().isForbidden());
        call(post("/api/v1/jobs/tests/try"), recruiter, "RECRUITER", body.replace("[\"\", \"x\"]", "[]")).andExpect(status().isBadRequest());
    }
}
