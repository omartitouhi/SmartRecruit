package com.smartrecruit.application.controller;

import com.jayway.jsonpath.JsonPath;
import com.smartrecruit.application.mail.EmailSender;
import com.smartrecruit.application.model.Application;
import com.smartrecruit.application.model.ApplicationStatus;
import com.smartrecruit.application.model.Interview;
import com.smartrecruit.application.model.InterviewMode;
import com.smartrecruit.application.model.InterviewSlot;
import com.smartrecruit.application.model.InterviewStatus;
import com.smartrecruit.application.model.Notification;
import com.smartrecruit.application.support.ApiTestSupport;
import com.smartrecruit.application.support.FakeServices;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.ResultActions;

import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.startsWith;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.timeout;
import static org.mockito.Mockito.verify;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** BE-INT-02 — the candidate confirms a proposed slot and downloads the interview as an iCalendar file. */
class InterviewConfirmIntegrationTest extends ApiTestSupport {

    private static final DateTimeFormatter ICS_UTC = DateTimeFormatter.ofPattern("yyyyMMdd'T'HHmmss'Z'").withZone(ZoneOffset.UTC);

    @MockitoBean
    private EmailSender emailSender;

    private final UUID recruiterId = UUID.randomUUID();
    private final UUID teammateId = UUID.randomUUID();
    private final UUID companyId = UUID.randomUUID();
    private final UUID candidateId = UUID.randomUUID();
    private final UUID jobId = UUID.randomUUID();
    private final Instant tomorrow = Instant.now().plus(1, ChronoUnit.DAYS).truncatedTo(ChronoUnit.HOURS).plus(1, ChronoUnit.HOURS);

    @BeforeEach
    void stubs() {
        stubCompanyOf(recruiterId, companyId);
        stubJob(jobId, companyId, "PUBLISHED", Instant.parse("2026-01-01T00:00:00Z"));
        FakeServices.on("POST /internal/v1/audit-events", 201, "");
        FakeServices.on("GET /internal/v1/companies/" + companyId + "/members", 200,
                "[\"%s\",\"%s\"]".formatted(recruiterId, teammateId));
        FakeServices.on("GET /internal/v1/accounts/" + teammateId, 200,
                "{\"id\":\"%s\",\"email\":\"lea@acme.test\",\"status\":\"ACTIVE\"}".formatted(teammateId));
    }

    private Application saved(ApplicationStatus status) {
        return applications.save(Application.builder().id(UUID.randomUUID()).jobId(jobId).candidateId(candidateId)
                .companyId(companyId).status(status).appliedAt(Instant.now()).build());
    }

    /** Proposes two slots and returns the id of the later one. */
    private String proposeAndPickSecondSlot(Application application) throws Exception {
        String body = mockMvc.perform(as(post("/api/v1/applications/" + application.getId() + "/interview"), recruiterId, "RECRUITER")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"slots\":[\"%s\",\"%s\"],\"durationMinutes\":45,\"mode\":\"VIDEO\",\"location\":\"https://meet.example/abc\"}"
                                .formatted(tomorrow, tomorrow.plus(1, ChronoUnit.DAYS))))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        return JsonPath.read(body, "$.interview.slots[1].id");
    }

    private ResultActions confirm(UUID caller, UUID applicationId, String slotId) throws Exception {
        return mockMvc.perform(as(post("/api/v1/applications/" + applicationId + "/interview/confirm"), caller, "CANDIDATE")
                .contentType(MediaType.APPLICATION_JSON).content("{\"slotId\":\"%s\"}".formatted(slotId)));
    }

    private ResultActions calendar(UUID caller, String role, UUID applicationId) throws Exception {
        return mockMvc.perform(as(get("/api/v1/applications/" + applicationId + "/interview.ics"), caller, role));
    }

    private List<UUID> notified(String type) {
        return notifications.findAll().stream().filter(n -> n.getType().equals(type)).map(Notification::getUserId).toList();
    }

    @Test
    void confirmingASlotNotifiesTheRecruitersAndCannotBeRepeated() throws Exception {
        Application application = saved(ApplicationStatus.INTERVIEW);
        String slotId = proposeAndPickSecondSlot(application);

        confirm(candidateId, application.getId(), slotId)
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.interview.status").value("CONFIRMED"))
                .andExpect(jsonPath("$.interview.scheduledAt").value(tomorrow.plus(1, ChronoUnit.DAYS).toString()))
                .andExpect(jsonPath("$.interview.slots.length()").value(2))
                .andExpect(jsonPath("$.notesCount").doesNotExist());

        assertThat(notified("INTERVIEW_CONFIRMED")).containsExactlyInAnyOrder(recruiterId, teammateId);
        verify(emailSender, timeout(5000)).send(eq("lea@acme.test"), eq("Entretien confirmé par le candidat"), anyString());
        assertThat(FakeServices.calls("POST /internal/v1/audit-events"))
                .anyMatch(call -> call.body().contains("INTERVIEW_CONFIRMED"));

        confirm(candidateId, application.getId(), slotId).andExpect(status().isConflict());
    }

    @Test
    void onlyTheOwnerCanConfirmAKnownSlotOfAnOpenProposal() throws Exception {
        Application application = saved(ApplicationStatus.INTERVIEW);
        String slotId = proposeAndPickSecondSlot(application);

        confirm(UUID.randomUUID(), application.getId(), slotId).andExpect(status().isForbidden());
        confirm(candidateId, UUID.randomUUID(), slotId).andExpect(status().isNotFound());
        confirm(candidateId, application.getId(), UUID.randomUUID().toString()).andExpect(status().isConflict());
        mockMvc.perform(as(post("/api/v1/applications/" + application.getId() + "/interview/confirm"), candidateId, "CANDIDATE")
                .contentType(MediaType.APPLICATION_JSON).content("{}")).andExpect(status().isBadRequest());
        mockMvc.perform(as(post("/api/v1/applications/" + application.getId() + "/interview/confirm"), recruiterId, "RECRUITER")
                .contentType(MediaType.APPLICATION_JSON).content("{\"slotId\":\"%s\"}".formatted(slotId)))
                .andExpect(status().isForbidden());

        mockMvc.perform(as(delete("/api/v1/applications/" + application.getId() + "/interview"), recruiterId, "RECRUITER"))
                .andExpect(status().isOk());
        confirm(candidateId, application.getId(), slotId).andExpect(status().isConflict());
        confirm(candidateId, saved(ApplicationStatus.IN_REVIEW).getId(), slotId).andExpect(status().isConflict());
    }

    @Test
    void pastSlotCannotBeConfirmedAndUserServiceOutageFallsBackOnTheProposer() throws Exception {
        Application application = saved(ApplicationStatus.INTERVIEW);
        UUID past = UUID.randomUUID();
        UUID future = UUID.randomUUID();
        application.setInterview(Interview.builder().mode(InterviewMode.PHONE).durationMinutes(30)
                .status(InterviewStatus.PROPOSED).proposedBy(recruiterId)
                .slots(List.of(new InterviewSlot(past, Instant.now().minus(1, ChronoUnit.HOURS)), new InterviewSlot(future, tomorrow)))
                .build());
        applications.save(application);
        FakeServices.on("GET /internal/v1/companies/" + companyId + "/members", 500, "");

        confirm(candidateId, application.getId(), past.toString()).andExpect(status().isConflict());
        confirm(candidateId, application.getId(), future.toString()).andExpect(status().isOk());

        assertThat(notified("INTERVIEW_CONFIRMED")).containsExactly(recruiterId);
    }

    @Test
    void calendarIsAValidICalendarForTheCandidateAndTheRecruiters() throws Exception {
        Application application = saved(ApplicationStatus.INTERVIEW);
        String slotId = proposeAndPickSecondSlot(application);
        calendar(candidateId, "CANDIDATE", application.getId()).andExpect(status().isConflict());
        confirm(candidateId, application.getId(), slotId).andExpect(status().isOk());

        String ics = calendar(candidateId, "CANDIDATE", application.getId())
                .andExpect(status().isOk())
                .andExpect(header().string("Content-Type", startsWith("text/calendar")))
                .andExpect(header().string("Content-Disposition",
                        "attachment; filename=\"entretien-" + application.getId() + ".ics\""))
                .andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8);

        Instant start = tomorrow.plus(1, ChronoUnit.DAYS);
        assertThat(ics).startsWith("BEGIN:VCALENDAR\r\nVERSION:2.0\r\n").endsWith("END:VCALENDAR\r\n")
                .contains("BEGIN:VEVENT\r\n", "UID:interview-" + application.getId() + "@smartrecruit\r\n",
                        "DTSTART:" + ICS_UTC.format(start) + "\r\n",
                        "DTEND:" + ICS_UTC.format(start.plus(45, ChronoUnit.MINUTES)) + "\r\n",
                        "SUMMARY:Entretien – Dev Java\r\n", "URL:https://meet.example/abc\r\n", "DTSTAMP:");
        assertThat(ics.replace("\r\n", "")).doesNotContain("\n");

        calendar(recruiterId, "RECRUITER", application.getId()).andExpect(status().isOk());
        calendar(UUID.randomUUID(), "CANDIDATE", application.getId()).andExpect(status().isForbidden());
        UUID stranger = UUID.randomUUID();
        stubCompanyOf(stranger, UUID.randomUUID());
        calendar(stranger, "RECRUITER", application.getId()).andExpect(status().isForbidden());
        calendar(UUID.randomUUID(), "ADMIN", application.getId()).andExpect(status().isForbidden());
        calendar(candidateId, "CANDIDATE", UUID.randomUUID()).andExpect(status().isNotFound());
    }

    @Test
    void interviewPlannedBeforeSlotsExistedIsExportedWithoutJobTitleWhenJobServiceFails() throws Exception {
        Application application = saved(ApplicationStatus.INTERVIEW);
        application.setInterview(Interview.builder().scheduledAt(tomorrow).mode(InterviewMode.ON_SITE)
                .location("12 rue de la Paix, Paris").build());
        applications.save(application);
        FakeServices.on("GET /internal/v1/jobs/" + jobId, 500, "");

        String ics = calendar(candidateId, "CANDIDATE", application.getId()).andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8);

        assertThat(ics).contains("SUMMARY:Entretien SmartRecruit\r\n", "LOCATION:12 rue de la Paix\\, Paris\r\n")
                .doesNotContain("URL:");
    }
}
