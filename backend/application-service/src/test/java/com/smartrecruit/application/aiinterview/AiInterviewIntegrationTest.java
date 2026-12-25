package com.smartrecruit.application.aiinterview;

import com.jayway.jsonpath.JsonPath;
import com.smartrecruit.application.aiinterview.AiInterview.Status;
import com.smartrecruit.application.model.Application;
import com.smartrecruit.application.model.ApplicationStatus;
import com.smartrecruit.application.security.InternalIdentityVerifier;
import com.smartrecruit.application.support.ApiTestSupport;
import com.smartrecruit.application.support.FakeServices;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.web.servlet.ResultActions;

import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.nullValue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** BE-AIINT-01 to 05 — first interview led by the AI: setup, consent, answers, form without AI, review, retention. */
class AiInterviewIntegrationTest extends ApiTestSupport {

    private static final String BASE = "/api/v1/applications/ai-interviews";
    private static final String FOLLOW_UP = "POST /api/v1/ai/interview/first/follow-up";
    private static final String NOTES = "POST /api/v1/ai/interview/first/notes";
    private static final String AGREED = "{\"mode\":\"AI\",\"consent\":true,\"voice\":true}";
    private static final String FORM = "{\"mode\":\"WITHOUT_AI\",\"consent\":false,\"voice\":false}";
    private static final byte[] VOICE = "\u001aE\u00df\u00a3 une voix".getBytes(StandardCharsets.ISO_8859_1);

    @Autowired
    private AiInterviewSetupRepository setups;
    @Autowired
    private AiInterviewRepository interviews;
    @Autowired
    private AiInterviewRecordingRepository recordings;
    @Autowired
    private AiInterviewScheduler scheduler;

    private final UUID companyId = UUID.randomUUID();
    private final UUID recruiterId = UUID.randomUUID();
    private final UUID strangerId = UUID.randomUUID();
    private final UUID candidateId = UUID.randomUUID();
    private final UUID jobId = UUID.randomUUID();
    private final String job = BASE + "/jobs/" + jobId;
    private UUID applicationId;

    @BeforeEach
    void setUp() {
        recordings.deleteAll();
        interviews.deleteAll();
        setups.deleteAll();
        FakeServices.on("POST /internal/v1/audit-events", 201, "");
        stubMembership(recruiterId, companyId, "MEMBER");
        stubMembership(strangerId, UUID.randomUUID(), "OWNER");
        stubMembers(companyId, recruiterId);
        stubJob(jobId, companyId, "PUBLISHED", Instant.now());
        stubReadiness(candidateId, true, true, Instant.now());
        stubAccount(candidateId, "sami@example.com", "ACTIVE");
        FakeServices.on(FOLLOW_UP, 200, "{\"question\":null}");
        FakeServices.on(NOTES, 200, """
                {"criteria":[{"criterion":"Expérience","level":"SOLID","evidence":[{"quote":"réduit de 30 %","shows":"RESULT"}],"missing":["ROLE"]},
                {"criterion":"Motivation","level":"NONE","evidence":[],"missing":[]}],"engine":"rules"}""");
        applicationId = application(candidateId, false, ApplicationStatus.RECEIVED);
    }

    private UUID application(UUID candidate, boolean anonymous, ApplicationStatus status) {
        return applications.save(Application.builder().id(UUID.randomUUID()).candidateId(candidate).companyId(companyId).jobId(jobId)
                .status(status).anonymous(anonymous).appliedAt(Instant.now()).statusHistory(List.of()).build()).getId();
    }

    private static String setup(boolean autoInvite, int followUps, String second) {
        return ("{\"enabled\":true,\"autoInvite\":%s,\"questions\":[{\"criterion\":\"Expérience\",\"text\":\"Racontez un projet.\"},"
                + "{\"criterion\":\"%s\",\"text\":\"Pourquoi ce poste ?\"}],\"followUps\":%d,\"daysToAnswer\":7,\"retentionDays\":90}")
                .formatted(autoInvite, second, followUps);
    }

    private ResultActions recruiter(org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder request, String json)
            throws Exception {
        return call(request, recruiterId, "RECRUITER", json);
    }

    private ResultActions candidate(org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder request, String json)
            throws Exception {
        return call(request, candidateId, "CANDIDATE", json);
    }

    private String mine() {
        return BASE + "/me/" + applicationId;
    }

    private ResultActions invite(UUID... ids) throws Exception {
        return recruiter(post(job + "/invitations"),
                "{\"applicationIds\":[" + String.join(",", java.util.Arrays.stream(ids).map(id -> "\"" + id + "\"").toList()) + "]}");
    }

    private void invited(int followUps) throws Exception {
        recruiter(put(job + "/setup"), setup(false, followUps, "Motivation")).andExpect(status().isOk());
        invite(applicationId).andExpect(status().isOk()).andExpect(jsonPath("$.invited.length()").value(1));
    }

    private ResultActions answer(int step, String text, byte[] audio) throws Exception {
        var request = multipart(mine() + "/answers");
        if (audio != null) {
            request.file(new MockMultipartFile("audio", "voix.webm", "audio/webm", audio));
        }
        long now = Instant.now().getEpochSecond();
        return mockMvc.perform(request.param("step", Integer.toString(step)).param("answer", text)
                .header(InternalIdentityVerifier.USER_ID, candidateId.toString()).header(InternalIdentityVerifier.USER_ROLE, "CANDIDATE")
                .header(InternalIdentityVerifier.TIMESTAMP, Long.toString(now))
                .header(InternalIdentityVerifier.SIGNATURE, verifier.sign(candidateId.toString(), "CANDIDATE", now)));
    }

    /** Two answers with the AI, the first one recorded. */
    private void completed() throws Exception {
        invited(0);
        candidate(post(mine() + "/start"), AGREED).andExpect(status().isOk());
        answer(0, "Le délai a été réduit de 30 %.", VOICE).andExpect(status().isOk());
        answer(1, "", null).andExpect(status().isOk()).andExpect(jsonPath("$.status").value("COMPLETED"));
        await().untilAsserted(() -> assertThat(interviews.findById(applicationId).orElseThrow().getNotes()).isNotNull());
    }

    private void change(java.util.function.Consumer<AiInterview> change) {
        AiInterview interview = interviews.findById(applicationId).orElseThrow();
        change.accept(interview);
        interviews.save(interview);
    }

    // ---- Offer ----

    @Test
    void aCompanySetsUpTheInterviewOfItsOffer() throws Exception {
        recruiter(get(job + "/setup"), null).andExpect(status().isOk()).andExpect(jsonPath("$.saved").value(false))
                .andExpect(jsonPath("$.enabled").value(false)).andExpect(jsonPath("$.questions.length()").value(4));
        mockMvc.perform(get(job + "/announcement")).andExpect(status().isOk()).andExpect(jsonPath("$.enabled").value(false));

        recruiter(put(job + "/setup"), setup(true, 2, "Motivation")).andExpect(status().isOk()).andExpect(jsonPath("$.saved").value(true));
        // Before applying, everyone reads that it exists, never the questions.
        mockMvc.perform(get(job + "/announcement")).andExpect(jsonPath("$.enabled").value(true)).andExpect(jsonPath("$.questions").value(2))
                .andExpect(jsonPath("$.daysToAnswer").value(7)).andExpect(jsonPath("$.retentionDays").value(90));

        recruiter(put(job + "/setup"), setup(true, 3, "Motivation")).andExpect(status().isBadRequest());
        recruiter(put(job + "/setup"), setup(true, 1, "expérience")).andExpect(status().isBadRequest());
        call(put(job + "/setup"), strangerId, "RECRUITER", setup(true, 1, "Motivation")).andExpect(status().isForbidden());
        candidate(get(job + "/setup"), null).andExpect(status().isForbidden());
        recruiter(get(BASE + "/jobs/" + UUID.randomUUID() + "/setup"), null).andExpect(status().isNotFound());
    }

    @Test
    void aRecruiterInvitesTheCandidatesTheyChoose() throws Exception {
        invite(applicationId).andExpect(status().isConflict());
        invited(1);
        UUID rejected = application(UUID.randomUUID(), false, ApplicationStatus.REJECTED);
        invite(applicationId, rejected, UUID.randomUUID()).andExpect(status().isOk()).andExpect(jsonPath("$.invited.length()").value(0))
                .andExpect(jsonPath("$.failed[0].error").value("Ce candidat est déjà invité"))
                .andExpect(jsonPath("$.failed[1].error").value("Cette candidature n'est plus en cours"))
                .andExpect(jsonPath("$.failed[2].error").value("Candidature introuvable"));
        recruiter(get(job), null).andExpect(jsonPath("$.length()").value(1)).andExpect(jsonPath("$[0].status").value("INVITED"));
        call(get(job), strangerId, "RECRUITER", null).andExpect(status().isForbidden());
        await().untilAsserted(() -> assertThat(notifications.findAll()).anySatisfy(sent -> {
            assertThat(sent.getUserId()).isEqualTo(candidateId);
            assertThat(sent.getLink()).isEqualTo("/candidate/first-interview/" + applicationId);
        }));
    }

    @Test
    void anOfferCanInviteEachNewApplication() throws Exception {
        recruiter(put(job + "/setup"), setup(true, 1, "Motivation")).andExpect(status().isOk());
        UUID newcomer = UUID.randomUUID();
        stubReadiness(newcomer, true, true, Instant.now());
        mockMvc.perform(as(post("/api/v1/applications"), newcomer, "CANDIDATE", true)
                        .contentType("application/json").content("{\"jobId\":\"" + jobId + "\"}")).andExpect(status().isCreated());
        call(get(BASE + "/me"), newcomer, "CANDIDATE", null).andExpect(jsonPath("$.length()").value(1))
                .andExpect(jsonPath("$[0].status").value("INVITED")).andExpect(jsonPath("$[0].open").value(true))
                .andExpect(jsonPath("$[0].questions").value(2)).andExpect(jsonPath("$[0].current").value(nullValue()));
    }

    // ---- With the AI ----

    @Test
    void nothingStartsWithoutAnAgreement() throws Exception {
        invited(1);
        answer(0, "Bonjour", null).andExpect(status().isConflict());
        candidate(post(mine() + "/start"), "{\"mode\":\"AI\",\"consent\":false,\"voice\":true}").andExpect(status().isBadRequest());
        candidate(post(mine() + "/start"), "{\"consent\":true}").andExpect(status().isBadRequest());
        call(post(mine() + "/start"), UUID.randomUUID(), "CANDIDATE", AGREED).andExpect(status().isNotFound());
        candidate(post(mine() + "/start"), "{\"mode\":\"AI\",\"consent\":true,\"voice\":false}").andExpect(status().isOk())
                .andExpect(jsonPath("$.voiceConsent").value(false)).andExpect(jsonPath("$.current.text").value("Racontez un projet."));
        // Agreed to the AI, not to be recorded.
        answer(0, "Bonjour", VOICE).andExpect(status().isForbidden());
        candidate(post(mine() + "/start"), AGREED).andExpect(status().isConflict());
        assertThat(recordings.count()).isZero();
    }

    @Test
    void theAiAsksFollowUpsThenTheNextQuestion() throws Exception {
        invited(1);
        FakeServices.on(FOLLOW_UP, 200, "{\"question\":\"Et quel résultat ?\"}");
        candidate(post(mine() + "/start"), AGREED).andExpect(jsonPath("$.current.step").value(0));
        answer(0, "Un projet Java.", null).andExpect(status().isOk()).andExpect(jsonPath("$.current.text").value("Et quel résultat ?"))
                .andExpect(jsonPath("$.current.followUp").value(true)).andExpect(jsonPath("$.current.question").value(0));
        answer(0, "Encore", null).andExpect(status().isConflict());
        // The setup allows one follow-up: the AI is not asked for another.
        answer(1, "Un délai réduit.", null).andExpect(jsonPath("$.current.text").value("Pourquoi ce poste ?"))
                .andExpect(jsonPath("$.current.criterion").value("Motivation"));
        assertThat(FakeServices.calls(FOLLOW_UP)).singleElement().satisfies(sent ->
                assertThat(sent.body()).contains("Un projet Java.", "Pourquoi ce poste ?").doesNotContain(candidateId.toString()));
        // ai-service down: the interview goes on without follow-up.
        FakeServices.on(FOLLOW_UP, 500, "");
        answer(2, "Pour apprendre.", null).andExpect(jsonPath("$.status").value("COMPLETED")).andExpect(jsonPath("$.exchanges.length()").value(3));
        answer(3, "Trop tard", null).andExpect(status().isConflict());
    }

    @Test
    void theCompanyReadsTheAnswersAndDecidesItself() throws Exception {
        invited(0);
        candidate(post(mine() + "/start"), AGREED);
        answer(0, "Le délai a été réduit de 30 %.", VOICE).andExpect(status().isOk());
        // Nothing to read before the end.
        recruiter(get(BASE + "/" + applicationId), null).andExpect(status().isOk()).andExpect(jsonPath("$.exchanges.length()").value(0));
        recruiter(get(BASE + "/" + applicationId + "/recordings/0"), null).andExpect(status().isForbidden());
        recruiter(put(BASE + "/" + applicationId + "/review"), "{\"ratings\":{\"Expérience\":4,\"Motivation\":3}}").andExpect(status().isConflict());
        answer(1, "", null).andExpect(jsonPath("$.status").value("COMPLETED"));
        await().untilAsserted(() -> assertThat(interviews.findById(applicationId).orElseThrow().getNotes()).isNotNull());

        recruiter(get(BASE + "/" + applicationId), null).andExpect(jsonPath("$.exchanges[0].recorded").value(true))
                .andExpect(jsonPath("$.notes.criteria[0].level").value("SOLID")).andExpect(jsonPath("$.notesPending").value(false));
        recruiter(get(BASE + "/" + applicationId + "/recordings/0"), null).andExpect(status().isOk()).andExpect(content().bytes(VOICE))
                .andExpect(header().string("Content-Type", "audio/webm")).andExpect(header().string("Cache-Control", containsString("no-store")));
        recruiter(get(BASE + "/" + applicationId + "/recordings/1"), null).andExpect(status().isNotFound());
        assertThat(recordings.findAll().getFirst().getContent()).isNotEqualTo(VOICE);

        recruiter(put(BASE + "/" + applicationId + "/review"), "{\"ratings\":{\"Expérience\":4}}").andExpect(status().isBadRequest());
        recruiter(put(BASE + "/" + applicationId + "/review"), "{\"ratings\":{\"Expérience\":4,\"Motivation\":6}}").andExpect(status().isBadRequest());
        recruiter(put(BASE + "/" + applicationId + "/review"), "{\"ratings\":{\"Expérience\":4,\"Motivation\":2},\"comment\":\"À voir\"}")
                .andExpect(status().isOk()).andExpect(jsonPath("$.review.ratings.Motivation").value(2));
        recruiter(get(job), null).andExpect(jsonPath("$[0].reviewed").value(true));
        // The candidate reads the notes of the AI, not what the company wrote; the status did not move.
        String seen = candidate(get(mine()), null).andExpect(jsonPath("$.notes.criteria.length()").value(2)).andReturn().getResponse()
                .getContentAsString(StandardCharsets.UTF_8);
        assertThat(seen).doesNotContain("À voir", "review");
        assertThat(applications.findById(applicationId).orElseThrow().getStatus()).isEqualTo(ApplicationStatus.RECEIVED);

        call(get(BASE + "/" + applicationId), strangerId, "RECRUITER", null).andExpect(status().isForbidden());
        call(get(BASE + "/" + applicationId + "/recordings/0"), strangerId, "RECRUITER", null).andExpect(status().isForbidden());
        call(get(BASE + "/" + applicationId + "/recordings/0"), UUID.randomUUID(), "CANDIDATE", null).andExpect(status().isNotFound());
        candidate(get(BASE + "/" + applicationId + "/recordings/0"), null).andExpect(status().isOk());
        invite(applicationId).andExpect(jsonPath("$.failed[0].error").value("Ce candidat a déjà passé son premier entretien"));
    }

    @Test
    void theVoiceStaysHiddenAsLongAsTheIdentity() throws Exception {
        applicationId = application(candidateId, true, ApplicationStatus.RECEIVED);
        completed();
        recruiter(get(BASE + "/" + applicationId), null).andExpect(jsonPath("$.anonymous").value(true))
                .andExpect(jsonPath("$.exchanges[0].recorded").value(false))
                .andExpect(jsonPath("$.exchanges[0].answer").value("Le délai a été réduit de 30 %."));
        recruiter(get(BASE + "/" + applicationId + "/recordings/0"), null).andExpect(status().isForbidden());
    }

    @Test
    void onlyARealRecordingIsStored() throws Exception {
        invited(0);
        candidate(post(mine() + "/start"), AGREED);
        answer(0, "Bonjour", "<script>".getBytes(StandardCharsets.UTF_8)).andExpect(status().isBadRequest());
        byte[] large = java.util.Arrays.copyOf(VOICE, AiInterviewRecordings.MAX_BYTES + 1);
        answer(0, "Bonjour", large).andExpect(status().is(413));
        answer(0, "a".repeat(3001), null).andExpect(status().isBadRequest());
        assertThat(recordings.count()).isZero();
        assertThat(AiInterviewRecordings.accept("OggS et la suite".getBytes(StandardCharsets.UTF_8)).contentType()).isEqualTo("audio/ogg");
        assertThat(AiInterviewRecordings.accept("....ftypmp42".getBytes(StandardCharsets.UTF_8)).contentType()).isEqualTo("audio/mp4");
    }

    @Test
    void notesAreRetriedWhenTheAiWasDown() throws Exception {
        FakeServices.on(NOTES, 500, "");
        invited(0);
        candidate(post(mine() + "/start"), AGREED);
        answer(0, "Un projet.", null);
        answer(1, "Pour apprendre.", null);
        await().untilAsserted(() -> assertThat(FakeServices.calls(NOTES)).hasSize(1));
        recruiter(get(BASE + "/" + applicationId), null).andExpect(jsonPath("$.notesPending").value(true));

        FakeServices.on(NOTES, 200, "{\"criteria\":[],\"engine\":\"rules\"}");
        scheduler.prepareMissingNotes(); // too early
        assertThat(FakeServices.calls(NOTES)).hasSize(1);
        change(interview -> interview.setCompletedAt(Instant.now().minus(1, ChronoUnit.HOURS)));
        scheduler.prepareMissingNotes();
        recruiter(get(BASE + "/" + applicationId), null).andExpect(jsonPath("$.notesPending").value(false));
    }

    // ---- Without AI ----

    @Test
    void refusingTheAiGivesTheSameQuestionsAsAForm() throws Exception {
        invited(2);
        candidate(post(mine() + "/start"), FORM).andExpect(status().isOk()).andExpect(jsonPath("$.form.length()").value(2))
                .andExpect(jsonPath("$.consentAt").value(nullValue())).andExpect(jsonPath("$.current").value(nullValue()));
        answer(0, "Bonjour", null).andExpect(status().isConflict());
        candidate(post(mine() + "/form"), "{\"answers\":[\"Un projet.\"]}").andExpect(status().isBadRequest());
        candidate(post(mine() + "/form"), "{\"answers\":[\" \",\"\"]}").andExpect(status().isBadRequest());
        candidate(post(mine() + "/form"), "{\"answers\":[\"Un projet.\",\"\"]}").andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("COMPLETED"));
        recruiter(get(BASE + "/" + applicationId), null).andExpect(jsonPath("$.mode").value("WITHOUT_AI"))
                .andExpect(jsonPath("$.exchanges[0].answer").value("Un projet.")).andExpect(jsonPath("$.notesPending").value(false))
                .andExpect(jsonPath("$.notes").value(nullValue()));
        candidate(delete(mine() + "/consent"), null).andExpect(status().isConflict());
        assertThat(FakeServices.calls(FOLLOW_UP)).isEmpty();
        assertThat(FakeServices.calls(NOTES)).isEmpty();
    }

    @Test
    void takingBackTheAgreementErasesEverythingAndLeavesTheForm() throws Exception {
        completed();
        candidate(delete(mine() + "/consent"), null).andExpect(status().isOk()).andExpect(jsonPath("$.status").value("INVITED"))
                .andExpect(jsonPath("$.withoutAiOnly").value(true)).andExpect(jsonPath("$.exchanges.length()").value(0))
                .andExpect(jsonPath("$.notes").value(nullValue()));
        assertThat(recordings.count()).isZero();
        candidate(post(mine() + "/start"), AGREED).andExpect(status().isConflict());
        candidate(post(mine() + "/start"), FORM).andExpect(status().isOk());
    }

    @Test
    void afterADecisionTakingBackTheAgreementOnlyErases() throws Exception {
        completed();
        Application rejected = applications.findById(applicationId).orElseThrow();
        rejected.setStatus(ApplicationStatus.REJECTED);
        applications.save(rejected);
        candidate(delete(mine() + "/consent"), null).andExpect(jsonPath("$.status").value("ERASED")).andExpect(jsonPath("$.open").value(false));
        candidate(post(mine() + "/start"), FORM).andExpect(status().isConflict());
    }

    // ---- Time ----

    @Test
    void anExpiredInvitationCanBeSentAgainAndKeepsTheAnswers() throws Exception {
        invited(0);
        candidate(post(mine() + "/start"), AGREED);
        answer(0, "Un projet.", null);
        change(interview -> interview.setExpiresAt(Instant.now().minusSeconds(1)));
        answer(1, "Trop tard", null).andExpect(status().isConflict()).andExpect(content().string(containsString("dépassé")));
        recruiter(get(job), null).andExpect(jsonPath("$[0].expired").value(true));
        invite(applicationId).andExpect(jsonPath("$.invited.length()").value(1));
        candidate(get(mine()), null).andExpect(jsonPath("$.current.step").value(1));
    }

    @Test
    void everythingIsErasedAfterTheRetentionPeriod() throws Exception {
        completed();
        scheduler.purge();
        assertThat(recordings.count()).isEqualTo(1);
        change(interview -> interview.setDeleteAfter(Instant.now().minusSeconds(1)));
        scheduler.purge();
        AiInterview erased = interviews.findById(applicationId).orElseThrow();
        assertThat(erased.getStatus()).isEqualTo(Status.ERASED);
        assertThat(erased.getExchanges()).isEmpty();
        assertThat(erased.getNotes()).isNull();
        assertThat(recordings.count()).isZero();
    }

    @Test
    void theCandidateTakesTheirAnswersAwayAndErasesThemWithTheirAccount() throws Exception {
        completed();
        UUID service = new UUID(0, 0);
        String export = call(get("/internal/v1/candidates/" + candidateId + "/export"), service, "SERVICE", null).andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8);
        assertThat(JsonPath.<String>read(export, "$.firstInterviews[0].exchanges[0].answer")).isEqualTo("Le délai a été réduit de 30 %.");
        call(delete("/internal/v1/candidates/" + candidateId + "/data"), service, "SERVICE", null).andExpect(status().isNoContent());
        assertThat(interviews.count()).isZero();
        assertThat(recordings.count()).isZero();
    }
}
