package com.smartrecruit.application.reference;

import com.jayway.jsonpath.JsonPath;
import com.smartrecruit.application.mail.EmailSender;
import com.smartrecruit.application.mail.MailDeliveryProperties;
import com.smartrecruit.application.model.Application;
import com.smartrecruit.application.model.ApplicationStatus;
import com.smartrecruit.application.model.Notification;
import com.smartrecruit.application.support.ApiTestSupport;
import com.smartrecruit.application.support.FakeServices;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.ResultActions;

import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.atLeastOnce;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** BE-REF-01 to 03 — references asked, people named by the candidate, answers without an account. */
class ReferenceIntegrationTest extends ApiTestSupport {

    private static final String BASE = "/api/v1/applications";
    private static final String MANAGER = "leila@ancienne-entreprise.tn";

    @Autowired
    private ReferenceRequestRepository requests;
    @Autowired
    private JobReferenceRepository references;
    @MockitoBean
    private EmailSender emails;

    private final UUID recruiter = UUID.randomUUID();
    private final UUID company = UUID.randomUUID();
    private final UUID candidate = UUID.randomUUID();
    private final UUID job = UUID.randomUUID();

    @BeforeEach
    void accounts() {
        references.deleteAll();
        requests.deleteAll();
        when(emails.properties()).thenReturn(new MailDeliveryProperties(true, null, "https://app.test"));
        stubCompanyOf(recruiter, company);
        stubJob(job, company, "PUBLISHED", Instant.parse("2026-01-01T00:00:00Z"));
        stubName(candidate, "Amira", "Ben Salah");
        stubAccount(candidate, "amira@demo.tn", "ACTIVE");
        stubAccount(recruiter, "rh@acme.tn", "ACTIVE");
    }

    private Application application(ApplicationStatus status) {
        return applications.save(Application.builder().id(UUID.randomUUID()).jobId(job).candidateId(candidate).companyId(company)
                .status(status).appliedAt(Instant.now()).build());
    }

    private static String referee(String email, boolean consent) {
        return "{\"name\":\"Leïla Trabelsi\",\"email\":\"%s\",\"relation\":\"MANAGER\",\"workedAt\":\"Ancienne entreprise\",\"consent\":%s}"
                .formatted(email, consent);
    }

    private ResultActions ask(UUID application) throws Exception {
        return call(put(BASE + "/" + application + "/references/request"), recruiter, "RECRUITER", "{\"wanted\":2}");
    }

    private String add(UUID application, String email) throws Exception {
        return JsonPath.read(call(post(BASE + "/" + application + "/references"), candidate, "CANDIDATE", referee(email, true))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString(), "$.id");
    }

    /** Token of the last link sent to this address. */
    private String tokenSentTo(String email) {
        ArgumentCaptor<String> body = ArgumentCaptor.forClass(String.class);
        verify(emails, atLeastOnce()).send(eq(email), any(), body.capture());
        return body.getValue().replaceAll("(?s).*https://app\\.test/reference\\?token=(\\S+).*", "$1");
    }

    private ResultActions anonymous(String action, String json) throws Exception {
        return mockMvc.perform(post(BASE + "/references/" + action).contentType(MediaType.APPLICATION_JSON).content(json));
    }

    private static String token(String token) {
        return "{\"token\":\"" + token + "\"}";
    }

    private static String answer(String token) {
        return ("{\"token\":\"%s\",\"ratings\":{\"SKILLS\":5,\"TEAMWORK\":4},\"strengths\":\"Fiable <b>et</b> curieuse\",\"improvements\":\" \","
                + "\"workAgain\":\"YES\"}").formatted(token);
    }

    private List<String> toldTo(UUID user) {
        return notifications.findAll().stream().filter(n -> n.getUserId().equals(user)).map(Notification::getMessage).toList();
    }

    @Test
    void theCompanyAsksAndReadsTheAnswerOfARefereeWithoutAccount() throws Exception {
        UUID id = application(ApplicationStatus.INTERVIEW).getId();
        call(get(BASE + "/" + id + "/references"), recruiter, "RECRUITER", null).andExpect(jsonPath("$.wanted").doesNotExist());
        ask(id).andExpect(status().isOk()).andExpect(jsonPath("$.wanted").value(2));
        ask(id).andExpect(status().isOk());
        assertThat(toldTo(candidate)).hasSize(1);

        add(id, " Leila@Ancienne-Entreprise.tn ".strip());
        String token = tokenSentTo(MANAGER);
        assertThat(references.findAll().getFirst().getTokenHash()).isNotEqualTo(token);
        anonymous("form", token(token)).andExpect(status().isOk()).andExpect(jsonPath("$.candidateName").value("Amira Ben Salah"))
                .andExpect(jsonPath("$.companyName").value("Acme")).andExpect(jsonPath("$.jobTitle").value("Dev Java"));
        anonymous("answer", "{\"token\":\"" + token + "\",\"ratings\":{\"SKILLS\":6},\"workAgain\":\"YES\"}").andExpect(status().isBadRequest());
        anonymous("answer", answer(token)).andExpect(status().isNoContent());
        // Once only.
        anonymous("answer", answer(token)).andExpect(status().isNotFound());
        anonymous("form", token(token)).andExpect(status().isNotFound());

        call(get(BASE + "/" + id + "/references"), recruiter, "RECRUITER", null).andExpect(jsonPath("$.references[0].status").value("ANSWERED"))
                .andExpect(jsonPath("$.references[0].answer.ratings.SKILLS").value(5)).andExpect(jsonPath("$.references[0].answer.workAgain").value("YES"))
                .andExpect(jsonPath("$.references[0].answer.strengths").value("Fiable et curieuse"));
        // The candidate knows that the person answered, not what.
        call(get(BASE + "/references/me"), candidate, "CANDIDATE", null).andExpect(jsonPath("$[0].references[0].status").value("ANSWERED"))
                .andExpect(jsonPath("$[0].references[0].answer").doesNotExist());
        call(delete(BASE + "/" + id + "/references/" + references.findAll().getFirst().getId()), candidate, "CANDIDATE", null).andExpect(status().isConflict());
    }

    @Test
    void referencesAreAskedFromTheInterviewOnByTheCompanyOnly() throws Exception {
        ask(application(ApplicationStatus.IN_REVIEW).getId()).andExpect(status().isConflict());
        UUID id = application(ApplicationStatus.INTERVIEW).getId();
        UUID stranger = UUID.randomUUID();
        stubCompanyOf(stranger, UUID.randomUUID());
        call(put(BASE + "/" + id + "/references/request"), stranger, "RECRUITER", "{\"wanted\":2}").andExpect(status().isForbidden());
        call(get(BASE + "/" + id + "/references"), stranger, "RECRUITER", null).andExpect(status().isForbidden());
        call(get(BASE + "/" + id + "/references"), candidate, "CANDIDATE", null).andExpect(status().isForbidden());
        call(put(BASE + "/" + id + "/references/request"), recruiter, "RECRUITER", "{\"wanted\":9}").andExpect(status().isBadRequest());
        // Nothing asked: nobody can be written to.
        call(post(BASE + "/" + id + "/references"), candidate, "CANDIDATE", referee(MANAGER, true)).andExpect(status().isNotFound());
    }

    @Test
    void theCandidateAgreesAndNamesOtherPeopleOnly() throws Exception {
        UUID id = application(ApplicationStatus.INTERVIEW).getId();
        ask(id);
        call(post(BASE + "/" + id + "/references"), candidate, "CANDIDATE", referee(MANAGER, false)).andExpect(status().isBadRequest());
        call(post(BASE + "/" + id + "/references"), candidate, "CANDIDATE", referee("AMIRA@demo.tn", true)).andExpect(status().isBadRequest());
        call(post(BASE + "/" + id + "/references"), candidate, "CANDIDATE", referee(MANAGER, true).replace("Leïla", "https://spam.example"))
                .andExpect(status().isBadRequest());
        call(post(BASE + "/" + id + "/references"), UUID.randomUUID(), "CANDIDATE", referee(MANAGER, true)).andExpect(status().isNotFound());
        add(id, MANAGER);
        call(post(BASE + "/" + id + "/references"), candidate, "CANDIDATE", referee(MANAGER, true)).andExpect(status().isConflict());
        for (int i = 1; i < ReferenceService.MAX_REFERENCES; i++) {
            add(id, "personne" + i + "@demo.tn");
        }
        call(post(BASE + "/" + id + "/references"), candidate, "CANDIDATE", referee("trop@demo.tn", true)).andExpect(status().isConflict());
    }

    @Test
    void aReminderReplacesTheLinkAndARemovalKillsIt() throws Exception {
        UUID id = application(ApplicationStatus.INTERVIEW).getId();
        ask(id);
        String reference = add(id, MANAGER);
        String first = tokenSentTo(MANAGER);
        String path = BASE + "/" + id + "/references/" + reference;
        call(post(path + "/reminder"), candidate, "CANDIDATE", null).andExpect(status().isConflict());
        JobReference stored = references.findAll().getFirst();
        stored.setSentAt(Instant.now().minus(Duration.ofDays(20)));
        stored.setExpiresAt(Instant.now().minus(Duration.ofDays(6)));
        references.save(stored);
        anonymous("form", token(first)).andExpect(status().isNotFound());
        call(get(BASE + "/references/me"), candidate, "CANDIDATE", null).andExpect(jsonPath("$[0].references[0].status").value("EXPIRED"));

        call(post(path + "/reminder"), candidate, "CANDIDATE", null).andExpect(status().isOk()).andExpect(jsonPath("$.status").value("WAITING"));
        String second = tokenSentTo(MANAGER);
        assertThat(second).isNotEqualTo(first);
        anonymous("form", token(second)).andExpect(status().isOk());
        call(delete(path), candidate, "CANDIDATE", null).andExpect(status().isNoContent());
        anonymous("form", token(second)).andExpect(status().isNotFound());
        call(delete(path), candidate, "CANDIDATE", null).andExpect(status().isNotFound());
    }

    @Test
    void aRefereeMayRefuseAndAClosedApplicationExpectsNothing() throws Exception {
        Application application = application(ApplicationStatus.INTERVIEW);
        ask(application.getId());
        add(application.getId(), MANAGER);
        add(application.getId(), "autre@demo.tn");
        // The company answers from the other service being down: the form still opens.
        FakeServices.on("GET /internal/v1/jobs/" + job, 503, "{}");
        FakeServices.on("GET /internal/v1/candidates/" + candidate + "/name", 503, "{}");
        anonymous("form", token(tokenSentTo(MANAGER))).andExpect(status().isOk()).andExpect(jsonPath("$.jobTitle").doesNotExist())
                .andExpect(jsonPath("$.candidateName").value("Un candidat"));
        anonymous("refusal", token(tokenSentTo(MANAGER))).andExpect(status().isNoContent());
        assertThat(toldTo(candidate)).contains("Leïla Trabelsi ne souhaite pas donner de référence");
        anonymous("refusal", token(tokenSentTo(MANAGER))).andExpect(status().isNotFound());

        application.setStatus(ApplicationStatus.REJECTED);
        applications.save(application);
        anonymous("answer", answer(tokenSentTo("autre@demo.tn"))).andExpect(status().isNotFound());
        anonymous("form", token("inconnu")).andExpect(status().isNotFound());
    }

    @Test
    void referencesFollowTheAccountOfTheCandidate() throws Exception {
        UUID id = application(ApplicationStatus.ACCEPTED).getId();
        ask(id);
        add(id, MANAGER);
        UUID service = UUID.randomUUID();
        call(get("/internal/v1/candidates/" + candidate + "/export"), service, "SERVICE", null).andExpect(status().isOk())
                .andExpect(jsonPath("$.references[0].references[0].email").value(MANAGER));
        call(delete("/internal/v1/candidates/" + candidate + "/data"), service, "SERVICE", null).andExpect(status().isNoContent());
        assertThat(references.count()).isZero();
        assertThat(requests.count()).isZero();
    }
}
