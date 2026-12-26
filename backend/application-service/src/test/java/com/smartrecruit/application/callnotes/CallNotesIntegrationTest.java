package com.smartrecruit.application.callnotes;

import com.smartrecruit.application.callnotes.CallNotes.Status;
import com.smartrecruit.application.client.AiCallNotesClient;
import com.smartrecruit.application.model.Application;
import com.smartrecruit.application.model.ApplicationStatus;
import com.smartrecruit.application.model.Interview;
import com.smartrecruit.application.model.InterviewMode;
import com.smartrecruit.application.model.InterviewStatus;
import com.smartrecruit.application.support.ApiTestSupport;
import com.smartrecruit.application.support.FakeServices;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.test.web.servlet.ResultActions;

import java.time.Duration;
import java.time.Instant;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** BE-NOTES-01 to 04 — notes of the AI on a live interview. */
class CallNotesIntegrationTest extends ApiTestSupport {

    private static final String AI = "/api/v1/ai/interview/live";
    private static final String TRANSCRIBE = "POST " + AI + "/transcribe";
    private static final String DRAFT = "POST " + AI + "/draft";

    @Autowired
    private CallNotesRepository notes;
    @Autowired
    private CallPassageRepository passages;
    @Autowired
    private CallNotesService service;
    @Autowired
    private CallNotesDrafts drafts;
    @Autowired
    private AiCallNotesClient ai;

    private final UUID recruiterId = UUID.randomUUID();
    private final UUID companyId = UUID.randomUUID();
    private final UUID candidateId = UUID.randomUUID();
    private final UUID jobId = UUID.randomUUID();
    private Application application;
    private String base;

    @BeforeEach
    void anInterviewUnderWay() {
        passages.deleteAll();
        notes.deleteAll();
        ReflectionTestUtils.setField(ai, "availability", null);
        stubCompanyOf(recruiterId, companyId);
        stubJob(jobId, companyId, "PUBLISHED", Instant.parse("2026-01-01T00:00:00Z"));
        stubName(candidateId, "Amira", "Ben Salah");
        FakeServices.on("GET " + AI + "/status", 200, "{\"speech\":true}");
        application = applications.save(Application.builder().id(UUID.randomUUID()).jobId(jobId).candidateId(candidateId).companyId(companyId)
                .status(ApplicationStatus.INTERVIEW).appliedAt(Instant.now()).interview(interview(Instant.now())).build());
        base = "/api/v1/applications/" + application.getId() + "/interview/notes";
    }

    private static Interview interview(Instant at) {
        return Interview.builder().scheduledAt(at).durationMinutes(30).mode(InterviewMode.VIDEO).status(InterviewStatus.CONFIRMED).build();
    }

    private ResultActions recruiter(String action) throws Exception {
        return call(post(base + action), recruiterId, "RECRUITER", null);
    }

    private ResultActions consent(boolean agreed) throws Exception {
        return call(put(base + "/consent"), candidateId, "CANDIDATE", "{\"agreed\":%s}".formatted(agreed));
    }

    private ResultActions say(UUID user, String role, UUID passage, String text, double secondsAgo) throws Exception {
        FakeServices.on(TRANSCRIBE, 200, "{\"text\":\"%s\",\"durationSeconds\":4}".formatted(text));
        return mockMvc.perform(as(put(base + "/passages/" + passage).param("secondsAgo", String.valueOf(secondsAgo)), user, role)
                .contentType(MediaType.APPLICATION_OCTET_STREAM).content(new byte[]{1, 2, 3}));
    }

    private void agreed() throws Exception {
        recruiter("/request").andExpect(status().isOk());
        consent(true).andExpect(status().isOk());
        // Said after the agreement.
        CallNotes found = notes.findAll().getFirst();
        found.setAgreedAt(Instant.now().minusSeconds(600));
        notes.save(found);
    }

    private void aConversation() throws Exception {
        agreed();
        say(candidateId, "CANDIDATE", UUID.randomUUID(), "J'ai migré une API Java en trois mois.", 10).andExpect(status().isNoContent());
        // Transcribed later, said before.
        say(recruiterId, "RECRUITER", UUID.randomUUID(), "Parlez-moi d'un projet Java.", 20).andExpect(status().isNoContent());
    }

    private static void draftReady() {
        FakeServices.on(DRAFT, 200, """
                {"points":[{"question":"Parlez-moi d'un projet Java.","summary":null,"quote":{"text":"J'ai migré une API Java","passage":1}}],
                 "criteria":[{"key":"TECHNICAL_SKILLS","label":"Compétences techniques","evidence":[{"text":"J'ai migré une API Java","passage":1}]},
                             {"key":"MOTIVATION","label":"Motivation","evidence":[]}],
                 "asked":[],"leftOut":1,"engine":"rules"}""");
    }

    @Test
    void nothingIsNotedBeforeTheCandidateAgrees() throws Exception {
        mockMvc.perform(as(get(base + "/state"), candidateId, "CANDIDATE")).andExpect(status().isOk())
                .andExpect(jsonPath("$.available").value(true)).andExpect(jsonPath("$.status").doesNotExist());
        consent(true).andExpect(status().isNotFound());
        say(candidateId, "CANDIDATE", UUID.randomUUID(), "Bonjour", 1).andExpect(status().isNotFound());

        recruiter("/request").andExpect(status().isOk()).andExpect(jsonPath("$.status").value("REQUESTED"));
        recruiter("/request").andExpect(status().isOk());
        assertThat(notifications.findAll()).singleElement().satisfies(told -> {
            assertThat(told.getUserId()).isEqualTo(candidateId);
            assertThat(told.getLink()).isEqualTo("/interviews/" + application.getId());
        });
        say(recruiterId, "RECRUITER", UUID.randomUUID(), "Bonjour", 1).andExpect(status().isConflict());
        assertThat(FakeServices.calls(TRANSCRIBE)).isEmpty();

        consent(true).andExpect(jsonPath("$.status").value("AGREED")).andExpect(jsonPath("$.agreedAt").exists());
        consent(false).andExpect(status().isConflict());
    }

    @Test
    void aRefusalIsFinalForTheCompanyButNotForTheCandidate() throws Exception {
        recruiter("/request");
        consent(false).andExpect(jsonPath("$.status").value("REFUSED")).andExpect(jsonPath("$.agreedAt").doesNotExist());
        recruiter("/request").andExpect(status().isConflict());
        consent(false).andExpect(status().isConflict());
        consent(true).andExpect(jsonPath("$.status").value("AGREED"));
    }

    @Test
    void whatIsSaidIsKeptAsTextInTheOrderItWasSaid() throws Exception {
        aConversation();
        UUID twice = UUID.randomUUID();
        say(candidateId, "CANDIDATE", twice, "<b>Oui</b>", 1).andExpect(status().isNoContent());
        say(candidateId, "CANDIDATE", twice, "Oui", 5).andExpect(status().isNoContent());
        say(candidateId, "CANDIDATE", UUID.randomUUID(), "", 1).andExpect(status().isNoContent());

        mockMvc.perform(as(get(base), recruiterId, "RECRUITER")).andExpect(status().isOk())
                .andExpect(jsonPath("$.passages.length()").value(3))
                .andExpect(jsonPath("$.passages[0].candidate").value(false))
                .andExpect(jsonPath("$.passages[1].text").value("J'ai migré une API Java en trois mois."))
                .andExpect(jsonPath("$.passages[2].text").value("Oui"))
                .andExpect(jsonPath("$.jobTitle").value("Dev Java")).andExpect(jsonPath("$.draft").doesNotExist());
        // Neither who speaks nor the application is told to ai-service.
        assertThat(FakeServices.calls(TRANSCRIBE)).allSatisfy(call -> assertThat(call.query()).isNull());
    }

    @Test
    void eitherSideStopsTheNotes() throws Exception {
        aConversation();
        recruiter("/stop").andExpect(jsonPath("$.status").value("STOPPED")).andExpect(jsonPath("$.rounds[0]").value(1));
        say(candidateId, "CANDIDATE", UUID.randomUUID(), "Encore", 1).andExpect(status().isConflict());
        consent(true).andExpect(status().isConflict());
        recruiter("/request").andExpect(jsonPath("$.status").value("REQUESTED"));
        consent(true).andExpect(jsonPath("$.status").value("AGREED"));

        call(post(base + "/stop"), candidateId, "CANDIDATE", null).andExpect(jsonPath("$.status").value("REFUSED"));
        recruiter("/request").andExpect(status().isConflict());
    }

    @Test
    void theDraftQuotesThePassagesAndTellsTheRecruiter() throws Exception {
        recruiter("/draft").andExpect(status().isNotFound());
        agreed();
        recruiter("/draft").andExpect(status().isConflict());
        aSecondTime();
        draftReady();
        recruiter("/draft").andExpect(status().isAccepted());
        await().atMost(Duration.ofSeconds(10)).untilAsserted(() -> mockMvc.perform(as(get(base), recruiterId, "RECRUITER"))
                .andExpect(jsonPath("$.draftPending").value(false)).andExpect(jsonPath("$.draft.points.length()").value(1)));

        String said = passages.findByNotesIdOrderBySaidAtAscIdAsc(notes.findAll().getFirst().getId()).get(1).getId().toString();
        mockMvc.perform(as(get(base).param("round", "1"), recruiterId, "RECRUITER"))
                .andExpect(jsonPath("$.draft.points[0].quote.passage").value(said))
                .andExpect(jsonPath("$.draft.criteria[1].evidence.length()").value(0))
                .andExpect(jsonPath("$.draft.leftOut").value(1)).andExpect(jsonPath("$.outdated").value(false))
                .andExpect(jsonPath("$.current").value(true));
        assertThat(FakeServices.calls(DRAFT).getFirst().body()).contains("TECHNICAL_SKILLS", "\"speaker\":\"COMPANY\"")
                .doesNotContain("Amira", candidateId.toString());
        await().atMost(Duration.ofSeconds(10)).untilAsserted(() -> assertThat(notifications.findAll())
                .anyMatch(told -> told.getUserId().equals(recruiterId) && told.getLink().startsWith("/recruiter/interview-notes/")));

        say(candidateId, "CANDIDATE", UUID.randomUUID(), "Une dernière chose.", 1);
        mockMvc.perform(as(get(base), recruiterId, "RECRUITER")).andExpect(jsonPath("$.outdated").value(true));

        // The candidate reads the text and the summary, not the grid of the company.
        mockMvc.perform(as(get("/api/v1/applications/interview-notes/me"), candidateId, "CANDIDATE")).andExpect(status().isOk())
                .andExpect(jsonPath("$[0].passages.length()").value(3)).andExpect(jsonPath("$[0].points.length()").value(1))
                .andExpect(jsonPath("$[0].draft").doesNotExist()).andExpect(jsonPath("$[0].criteria").doesNotExist());
    }

    private void aSecondTime() throws Exception {
        say(candidateId, "CANDIDATE", UUID.randomUUID(), "J'ai migré une API Java en trois mois.", 10);
        say(recruiterId, "RECRUITER", UUID.randomUUID(), "Parlez-moi d'un projet Java.", 20);
    }

    @Test
    void theDraftIsMadeOnceTheRoomIsClosedAndTriedAgainLater() throws Exception {
        aConversation();
        drafts.prepareMissing();
        assertThat(FakeServices.calls(DRAFT)).isEmpty();

        CallNotes found = notes.findAll().getFirst();
        found.setClosesAt(Instant.now().minusSeconds(1));
        notes.save(found);
        drafts.prepareMissing();
        assertThat(notes.findAll().getFirst().isDraftPending()).isTrue();
        draftReady();
        // Someone may still be working on it.
        drafts.prepareMissing();
        assertThat(notes.findAll().getFirst().getDraft()).isNull();

        found = notes.findAll().getFirst();
        found.setDraftRequestedAt(Instant.now().minus(Duration.ofMinutes(20)));
        notes.save(found);
        drafts.prepareMissing();
        assertThat(notes.findAll().getFirst().getDraft().passages()).isEqualTo(2);
        assertThat(notes.findAll().getFirst().isDraftPending()).isFalse();
    }

    @Test
    void theCandidateErasesEverything() throws Exception {
        aConversation();
        draftReady();
        mockMvc.perform(as(delete(base + "/1"), UUID.randomUUID(), "CANDIDATE")).andExpect(status().isNotFound());
        mockMvc.perform(as(delete(base + "/1"), candidateId, "CANDIDATE")).andExpect(status().isNoContent());
        assertThat(passages.findAll()).isEmpty();
        mockMvc.perform(as(get(base), recruiterId, "RECRUITER")).andExpect(jsonPath("$.status").value("ERASED"))
                .andExpect(jsonPath("$.draft").doesNotExist()).andExpect(jsonPath("$.passages.length()").value(0));
        recruiter("/request").andExpect(status().isConflict());
        consent(true).andExpect(status().isConflict());
        drafts.prepare(notes.findAll().getFirst().getId());
        assertThat(notes.findAll().getFirst().getDraft()).isNull();
    }

    @Test
    void othersNeitherReadNorSpeak() throws Exception {
        aConversation();
        UUID stranger = UUID.randomUUID();
        stubCompanyOf(stranger, UUID.randomUUID());
        mockMvc.perform(as(get(base), stranger, "RECRUITER")).andExpect(status().isForbidden());
        mockMvc.perform(as(get(base), candidateId, "CANDIDATE")).andExpect(status().isForbidden());
        mockMvc.perform(as(get(base + "/state"), stranger, "CANDIDATE")).andExpect(status().isForbidden());
        say(stranger, "CANDIDATE", UUID.randomUUID(), "Bonjour", 1).andExpect(status().isForbidden());
        call(post(base + "/request"), candidateId, "CANDIDATE", null).andExpect(status().isForbidden());
        call(put(base + "/consent"), recruiterId, "RECRUITER", "{\"agreed\":true}").andExpect(status().isForbidden());
        call(put(base + "/consent"), candidateId, "CANDIDATE", "{}").andExpect(status().isBadRequest());
    }

    @Test
    void aBadPassageOrASilentServiceLosesNothingElse() throws Exception {
        agreed();
        say(candidateId, "CANDIDATE", UUID.randomUUID(), "Trop vieux", 7200).andExpect(status().isBadRequest());
        mockMvc.perform(as(put(base + "/passages/" + UUID.randomUUID()).param("secondsAgo", "1"), candidateId, "CANDIDATE")
                .content(new byte[CallNotesController.MAX_WAV_BYTES + 1])).andExpect(status().isBadRequest());
        FakeServices.on(TRANSCRIBE, 422, "{}");
        passage().andExpect(status().isBadRequest());
        FakeServices.on(TRANSCRIBE, 502, "{}");
        passage().andExpect(status().isServiceUnavailable());
        say(candidateId, "CANDIDATE", UUID.randomUUID(), "x".repeat(3500), 1).andExpect(status().isNoContent());
        assertThat(passages.findAll()).singleElement().satisfies(said -> assertThat(said.getText()).hasSize(CallPassage.TEXT_MAX));
    }

    private ResultActions passage() throws Exception {
        return mockMvc.perform(as(put(base + "/passages/" + UUID.randomUUID()).param("secondsAgo", "1"), candidateId, "CANDIDATE")
                .content(new byte[]{1}));
    }

    @Test
    void theRoomMustBeOpenAndTheTranscriptionInstalled() throws Exception {
        agreed();
        application.setInterview(interview(Instant.now().minus(Duration.ofHours(3))));
        applications.save(application);
        say(candidateId, "CANDIDATE", UUID.randomUUID(), "Trop tard", 1).andExpect(status().isConflict());
        recruiter("/request").andExpect(status().isConflict());

        notes.deleteAll();
        application.setInterview(interview(Instant.now()));
        applications.save(application);
        ReflectionTestUtils.setField(ai, "availability", null);
        FakeServices.on("GET " + AI + "/status", 503, "");
        recruiter("/request").andExpect(status().isServiceUnavailable());
        mockMvc.perform(as(get(base + "/state"), recruiterId, "RECRUITER")).andExpect(jsonPath("$.available").value(false));
    }

    @Test
    void theNotesGoWithTheirTimeOrWithTheAccount() throws Exception {
        aConversation();
        service.purge();
        assertThat(passages.findAll()).hasSize(2);
        String internal = "/internal/v1/candidates/" + candidateId;
        mockMvc.perform(as(get(internal + "/export"), UUID.randomUUID(), "SERVICE")).andExpect(status().isOk())
                .andExpect(jsonPath("$.interviewNotes[0].status").value(Status.AGREED.name()))
                .andExpect(jsonPath("$.interviewNotes[0].passages.length()").value(2));
        CallNotes found = notes.findAll().getFirst();
        found.setDeleteAfter(Instant.now().minusSeconds(1));
        notes.save(found);
        service.purge();
        assertThat(passages.findAll()).isEmpty();
        assertThat(notes.findAll()).isEmpty();

        aConversation();
        mockMvc.perform(as(delete(internal + "/data"), UUID.randomUUID(), "SERVICE")).andExpect(status().isNoContent());
        assertThat(passages.findAll()).isEmpty();
        assertThat(notes.findAll()).isEmpty();
    }
}
