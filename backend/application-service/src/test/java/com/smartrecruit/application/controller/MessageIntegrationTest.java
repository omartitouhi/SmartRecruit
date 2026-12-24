package com.smartrecruit.application.controller;

import com.jayway.jsonpath.JsonPath;
import com.smartrecruit.application.model.Application;
import com.smartrecruit.application.model.ApplicationStatus;
import com.smartrecruit.application.model.MessageTemplate;
import com.smartrecruit.application.model.Notification;
import com.smartrecruit.application.repository.ApplicationMessageRepository;
import com.smartrecruit.application.repository.MessageTemplateRepository;
import com.smartrecruit.application.support.ApiTestSupport;
import com.smartrecruit.application.support.FakeServices;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.test.web.servlet.ResultActions;

import java.time.Instant;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.nullValue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** BE-MSG-01: conversation about an application; BE-COMP-04: message templates of a company. */
class MessageIntegrationTest extends ApiTestSupport {

    private static final String TEMPLATES = "/api/v1/applications/message-templates";

    @Autowired
    private ApplicationMessageRepository messages;
    @Autowired
    private MessageTemplateRepository templates;

    private final UUID candidate = UUID.randomUUID();
    private final UUID recruiter = UUID.randomUUID();
    private final UUID teammate = UUID.randomUUID();
    private final UUID company = UUID.randomUUID();
    private final UUID stranger = UUID.randomUUID();

    @BeforeEach
    void companies() {
        messages.deleteAll();
        templates.deleteAll();
        stubCompanyOf(recruiter, company);
        stubCompanyOf(stranger, UUID.randomUUID());
        stubMembers(company, recruiter, teammate);
    }

    private Application application(ApplicationStatus status) {
        return applications.save(Application.builder().id(UUID.randomUUID()).jobId(UUID.randomUUID()).candidateId(candidate)
                .companyId(company).status(status).appliedAt(Instant.now()).build());
    }

    private ResultActions send(UUID caller, String role, Application application, String content) throws Exception {
        return call(post("/api/v1/applications/" + application.getId() + "/messages"), caller, role,
                "{\"content\":\"%s\"}".formatted(content));
    }

    private ResultActions thread(UUID caller, String role, Application application) throws Exception {
        return call(get("/api/v1/applications/" + application.getId() + "/messages"), caller, role, null);
    }

    @Test
    void bothSidesReadTheThreadButTheCandidateDoesNotLearnWhichRecruiterWrote() throws Exception {
        Application application = application(ApplicationStatus.IN_REVIEW);
        send(candidate, "CANDIDATE", application, " Bonjour ").andExpect(status().isCreated())
                .andExpect(jsonPath("$.content").value("Bonjour")).andExpect(jsonPath("$.fromCandidate").value(true));
        send(recruiter, "RECRUITER", application, "Bienvenue").andExpect(status().isCreated())
                .andExpect(jsonPath("$.senderId").value(recruiter.toString()));

        thread(candidate, "CANDIDATE", application).andExpect(status().isOk()).andExpect(jsonPath("$.open").value(true))
                .andExpect(jsonPath("$.messages[0].senderId").value(candidate.toString()))
                .andExpect(jsonPath("$.messages[1].content").value("Bienvenue"))
                .andExpect(jsonPath("$.messages[1].senderId").value(nullValue()));
        thread(recruiter, "RECRUITER", application).andExpect(jsonPath("$.messages.length()").value(2))
                .andExpect(jsonPath("$.messages[1].senderId").value(recruiter.toString()));
    }

    @Test
    void theOtherSideIsNotified() throws Exception {
        Application application = application(ApplicationStatus.INTERVIEW);

        send(candidate, "CANDIDATE", application, "Bonjour");
        assertThat(notifications.findAll()).extracting(Notification::getUserId).containsExactlyInAnyOrder(recruiter, teammate);

        notifications.deleteAll();
        send(recruiter, "RECRUITER", application, "Bonjour");
        assertThat(notifications.findAll()).extracting(Notification::getUserId).containsExactly(candidate);
    }

    @Test
    void aRecruiterWhoTurnedMessagesOffIsNotNotified() throws Exception {
        FakeServices.on("GET /internal/v1/recruiters/" + teammate + "/settings", 200, "{\"mutedInApp\":[\"MESSAGE_RECEIVED\"]}");

        send(candidate, "CANDIDATE", application(ApplicationStatus.INTERVIEW), "Bonjour").andExpect(status().isCreated());

        assertThat(notifications.findAll()).extracting(Notification::getUserId).containsExactly(recruiter);
    }

    @Test
    void theSignatureEndsTheMessagesOfTheRecruiterOnly() throws Exception {
        FakeServices.on("GET /internal/v1/recruiters/" + recruiter + "/settings", 200, "{\"signature\":\"Léa, Acme\"}");
        Application application = application(ApplicationStatus.IN_REVIEW);

        send(recruiter, "RECRUITER", application, "Bienvenue").andExpect(jsonPath("$.content").value("Bienvenue\n\nLéa, Acme"));
        send(recruiter, "RECRUITER", application, "x".repeat(1995)).andExpect(status().isCreated())
                .andExpect(jsonPath("$.content").value("x".repeat(1995)));
        send(candidate, "CANDIDATE", application, "Merci").andExpect(jsonPath("$.content").value("Merci"));
    }

    @Test
    void theMessageIsKeptWhenTheCompanyCannotBeNotified() throws Exception {
        FakeServices.on("GET /internal/v1/companies/" + company + "/members", 500, "");

        send(candidate, "CANDIDATE", application(ApplicationStatus.RECEIVED), "Bonjour").andExpect(status().isCreated());

        assertThat(messages.count()).isEqualTo(1);
        assertThat(notifications.count()).isZero();
    }

    @Test
    void anotherCompanyOrAnotherCandidateIsRefused() throws Exception {
        Application application = application(ApplicationStatus.IN_REVIEW);
        UUID alone = UUID.randomUUID();

        for (UUID caller : new UUID[]{stranger, alone}) {
            thread(caller, "RECRUITER", application).andExpect(status().isForbidden());
            send(caller, "RECRUITER", application, "Bonjour").andExpect(status().isForbidden());
        }
        thread(alone, "CANDIDATE", application).andExpect(status().isForbidden());
        send(alone, "CANDIDATE", application, "Bonjour").andExpect(status().isForbidden());
        thread(alone, "ADMIN", application).andExpect(status().isForbidden());
        assertThat(messages.count()).isZero();
    }

    @Test
    void aFinishedApplicationIsReadOnly() throws Exception {
        for (ApplicationStatus status : new ApplicationStatus[]{ApplicationStatus.REJECTED, ApplicationStatus.WITHDRAWN}) {
            Application application = application(status);
            send(recruiter, "RECRUITER", application, "Bonjour").andExpect(status().isConflict());
            thread(candidate, "CANDIDATE", application).andExpect(status().isOk()).andExpect(jsonPath("$.open").value(false));
        }
        send(candidate, "CANDIDATE", application(ApplicationStatus.ACCEPTED), "Merci").andExpect(status().isCreated());
    }

    @Test
    void anEmptyOrTooLongMessageOrAnUnknownApplicationIsRefused() throws Exception {
        Application application = application(ApplicationStatus.IN_REVIEW);
        send(candidate, "CANDIDATE", application, "  ").andExpect(status().isBadRequest());
        send(candidate, "CANDIDATE", application, "x".repeat(2001)).andExpect(status().isBadRequest());
        call(get("/api/v1/applications/" + UUID.randomUUID() + "/messages"), candidate, "CANDIDATE", null)
                .andExpect(status().isNotFound());
    }

    private static String template(String name, String content) {
        return "{\"name\":\"%s\",\"content\":\"%s\"}".formatted(name, content);
    }

    @Test
    void theTeamSharesItsTemplatesSortedByName() throws Exception {
        stubCompanyOf(teammate, company);
        call(post(TEMPLATES), recruiter, "RECRUITER", template(" Refus ", " Merci ")).andExpect(status().isCreated())
                .andExpect(jsonPath("$.name").value("Refus")).andExpect(jsonPath("$.content").value("Merci"));
        String id = JsonPath.read(call(post(TEMPLATES), recruiter, "RECRUITER", template("Accueil", "Bonjour"))
                .andReturn().getResponse().getContentAsString(), "$.id");

        call(put(TEMPLATES + "/" + id), teammate, "RECRUITER", template("Bienvenue", "Salut")).andExpect(status().isOk());
        call(get(TEMPLATES), teammate, "RECRUITER", null).andExpect(jsonPath("$[0].name").value("Bienvenue"))
                .andExpect(jsonPath("$[0].content").value("Salut")).andExpect(jsonPath("$[1].name").value("Refus"));
        call(delete(TEMPLATES + "/" + id), teammate, "RECRUITER", null).andExpect(status().isNoContent());
        call(delete(TEMPLATES + "/" + id), teammate, "RECRUITER", null).andExpect(status().isNotFound());
        assertThat(templates.count()).isEqualTo(1);
    }

    @Test
    void anotherCompanyNeitherSeesNorChangesATemplate() throws Exception {
        MessageTemplate ours = templates.save(MessageTemplate.builder().id(UUID.randomUUID()).companyId(company).name("Refus")
                .content("Merci").updatedAt(Instant.now()).build());

        call(get(TEMPLATES), stranger, "RECRUITER", null).andExpect(jsonPath("$.length()").value(0));
        call(put(TEMPLATES + "/" + ours.getId()), stranger, "RECRUITER", template("Autre", "x")).andExpect(status().isNotFound());
        call(delete(TEMPLATES + "/" + ours.getId()), stranger, "RECRUITER", null).andExpect(status().isNotFound());
        call(get(TEMPLATES), UUID.randomUUID(), "RECRUITER", null).andExpect(status().isForbidden());
        call(get(TEMPLATES), candidate, "CANDIDATE", null).andExpect(status().isForbidden());

        assertThat(templates.findAll()).singleElement().satisfies(t -> assertThat(t.getName()).isEqualTo("Refus"));
    }

    @Test
    void aCompanyHasFiftyTemplatesAtMost() throws Exception {
        for (int i = 0; i < 50; i++) {
            templates.save(MessageTemplate.builder().id(UUID.randomUUID()).companyId(company).name("M" + i).content("x")
                    .updatedAt(Instant.now()).build());
        }
        call(post(TEMPLATES), recruiter, "RECRUITER", template("De trop", "x")).andExpect(status().isConflict());
        call(post(TEMPLATES), stranger, "RECRUITER", template("Permis", "x")).andExpect(status().isCreated());
        call(post(TEMPLATES), stranger, "RECRUITER", template("", "")).andExpect(status().isBadRequest());
    }
}
