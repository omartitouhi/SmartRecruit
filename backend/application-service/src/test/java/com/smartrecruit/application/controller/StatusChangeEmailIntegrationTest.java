package com.smartrecruit.application.controller;

import com.smartrecruit.application.mail.EmailSender;
import com.smartrecruit.application.model.Application;
import com.smartrecruit.application.model.ApplicationStatus;
import com.smartrecruit.application.model.StatusHistoryEntry;
import com.smartrecruit.application.support.ApiTestSupport;
import com.smartrecruit.application.support.FakeServices;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.http.MediaType;
import org.springframework.test.context.bean.override.mockito.MockitoBean;

import java.time.Duration;
import java.time.Instant;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.timeout;
import static org.mockito.Mockito.verify;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** BE-NOTIF-02: the candidate is emailed when a recruiter changes the status, best effort. */
class StatusChangeEmailIntegrationTest extends ApiTestSupport {

    @MockitoBean
    private EmailSender emailSender;

    private final UUID recruiterId = UUID.randomUUID();
    private final UUID companyId = UUID.randomUUID();
    private final UUID candidateId = UUID.randomUUID();
    private final UUID jobId = UUID.randomUUID();

    @BeforeEach
    void stubs() {
        stubCompanyOf(recruiterId, companyId);
        FakeServices.on("POST /internal/v1/audit-events", 201, "");
    }

    private Application received() {
        Application application = Application.builder().id(UUID.randomUUID()).jobId(jobId).candidateId(candidateId)
                .companyId(companyId).status(ApplicationStatus.RECEIVED).appliedAt(Instant.parse("2026-01-01T00:00:00Z")).build();
        application.getStatusHistory().add(new StatusHistoryEntry(ApplicationStatus.RECEIVED, application.getAppliedAt(), candidateId));
        return applications.save(application);
    }

    private void change(Application application, String body) throws Exception {
        mockMvc.perform(as(patch("/api/v1/applications/" + application.getId() + "/status"), recruiterId, "RECRUITER")
                .contentType(MediaType.APPLICATION_JSON).content(body)).andExpect(status().isOk());
    }

    @Test
    void candidateReceivesAnEmailWithTheJobTitleAndTheMessage() throws Exception {
        FakeServices.on("GET /internal/v1/accounts/" + candidateId, 200,
                "{\"id\":\"%s\",\"email\":\"sami@example.com\",\"status\":\"ACTIVE\"}".formatted(candidateId));
        stubJob(jobId, companyId, "PUBLISHED", Instant.parse("2026-01-01T00:00:00Z"));

        change(received(), "{\"status\":\"IN_REVIEW\",\"message\":\"Profil retenu pour étude\"}");

        ArgumentCaptor<String> subject = ArgumentCaptor.forClass(String.class);
        ArgumentCaptor<String> body = ArgumentCaptor.forClass(String.class);
        verify(emailSender, timeout(5000)).send(org.mockito.ArgumentMatchers.eq("sami@example.com"), subject.capture(), body.capture());
        assertThat(subject.getValue()).isEqualTo("Votre candidature SmartRecruit : en cours d'étude");
        assertThat(body.getValue()).contains("l'offre « Dev Java »", "Profil retenu pour étude",
                "http://frontend.test/candidate/applications");
        assertThat(FakeServices.calls("GET /internal/v1/accounts/" + candidateId)).singleElement()
                .satisfies(call -> assertThat(call.role()).isEqualTo("SERVICE"));
    }

    @Test
    void unknownJobStillSendsAGenericEmail() throws Exception {
        FakeServices.on("GET /internal/v1/accounts/" + candidateId, 200,
                "{\"id\":\"%s\",\"email\":\"sami@example.com\",\"status\":\"ACTIVE\"}".formatted(candidateId));

        change(received(), "{\"status\":\"IN_REVIEW\"}");

        ArgumentCaptor<String> body = ArgumentCaptor.forClass(String.class);
        verify(emailSender, timeout(5000)).send(anyString(), anyString(), body.capture());
        assertThat(body.getValue()).contains("une offre", "en cours d'étude").doesNotContain("Message du recruteur");
    }

    @Test
    void authServiceOutageOrInactiveAccountNeverFailsTheStatusChange() throws Exception {
        FakeServices.on("GET /internal/v1/accounts/" + candidateId, 500, "");
        change(received(), "{\"status\":\"IN_REVIEW\"}");
        await().atMost(Duration.ofSeconds(5)).until(() -> !FakeServices.calls("GET /internal/v1/accounts/" + candidateId).isEmpty());
        FakeServices.on("GET /internal/v1/accounts/" + candidateId, 200,
                "{\"id\":\"%s\",\"email\":\"deleted@deleted.invalid\",\"status\":\"DELETED\"}".formatted(candidateId));
        change(received(), "{\"status\":\"IN_REVIEW\"}");

        await().atMost(Duration.ofSeconds(5)).until(() -> FakeServices.calls("GET /internal/v1/accounts/" + candidateId).size() >= 2);
        verify(emailSender, never()).send(anyString(), anyString(), anyString());
    }
}
