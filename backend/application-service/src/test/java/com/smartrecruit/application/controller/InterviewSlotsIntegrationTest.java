package com.smartrecruit.application.controller;

import com.smartrecruit.application.model.Application;
import com.smartrecruit.application.model.ApplicationStatus;
import com.smartrecruit.application.support.ApiTestSupport;
import com.smartrecruit.application.support.FakeServices;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.ResultActions;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** BE-INT-01 — interview slots proposed by the recruiter, and cancellation. */
class InterviewSlotsIntegrationTest extends ApiTestSupport {

    private final UUID recruiterId = UUID.randomUUID();
    private final UUID companyId = UUID.randomUUID();
    private final Instant tomorrow = Instant.now().plus(1, ChronoUnit.DAYS).truncatedTo(ChronoUnit.SECONDS);

    @BeforeEach
    void recruiterOfCompany() {
        stubCompanyOf(recruiterId, companyId);
        FakeServices.on("POST /internal/v1/audit-events", 201, "");
    }

    private Application save(UUID company, ApplicationStatus status) {
        return applications.save(Application.builder().id(UUID.randomUUID()).jobId(UUID.randomUUID())
                .candidateId(UUID.randomUUID()).companyId(company).status(status).appliedAt(Instant.now()).build());
    }

    private ResultActions propose(UUID caller, UUID id, Instant... slots) throws Exception {
        String list = String.join(",", java.util.Arrays.stream(slots).map(s -> "\"" + s + "\"").toList());
        return mockMvc.perform(as(post("/api/v1/applications/" + id + "/interview"), caller, "RECRUITER")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"slots\":[%s],\"mode\":\"VIDEO\",\"location\":\"https://meet.example/x\"}".formatted(list)));
    }

    @Test
    void proposingSlotsCreatesAProposedInterviewAndNotifiesTheCandidate() throws Exception {
        Application application = save(companyId, ApplicationStatus.INTERVIEW);

        propose(recruiterId, application.getId(), tomorrow.plus(1, ChronoUnit.DAYS), tomorrow)
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.interview.status").value("PROPOSED"))
                .andExpect(jsonPath("$.interview.slots.length()").value(2))
                .andExpect(jsonPath("$.interview.slots[0].startsAt").value(tomorrow.toString()))
                .andExpect(jsonPath("$.interview.mode").value("VIDEO"));

        assertThat(notifications.findAll()).anyMatch(n -> n.getUserId().equals(application.getCandidateId())
                && n.getType().equals("INTERVIEW_PROPOSED"));
    }

    @Test
    void otherCompanyWrongStatusPastSlotAndTooManySlotsAreRejected() throws Exception {
        UUID stranger = UUID.randomUUID();
        stubCompanyOf(stranger, UUID.randomUUID());
        Application interview = save(companyId, ApplicationStatus.INTERVIEW);

        propose(stranger, interview.getId(), tomorrow).andExpect(status().isForbidden());
        propose(recruiterId, save(companyId, ApplicationStatus.IN_REVIEW).getId(), tomorrow).andExpect(status().isConflict());
        propose(recruiterId, interview.getId(), Instant.now().minus(1, ChronoUnit.HOURS)).andExpect(status().isBadRequest());
        propose(recruiterId, interview.getId(), tomorrow, tomorrow, tomorrow, tomorrow, tomorrow, tomorrow)
                .andExpect(status().isBadRequest());
        propose(recruiterId, interview.getId()).andExpect(status().isBadRequest());
    }

    @Test
    void cancellingNotifiesTheCandidateAndCannotBeRepeated() throws Exception {
        Application application = save(companyId, ApplicationStatus.INTERVIEW);
        propose(recruiterId, application.getId(), tomorrow).andExpect(status().isOk());

        mockMvc.perform(as(delete("/api/v1/applications/" + application.getId() + "/interview"), recruiterId, "RECRUITER"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.interview.status").value("CANCELLED"));
        assertThat(notifications.findAll()).anyMatch(n -> n.getType().equals("INTERVIEW_CANCELLED"));

        mockMvc.perform(as(delete("/api/v1/applications/" + application.getId() + "/interview"), recruiterId, "RECRUITER"))
                .andExpect(status().isConflict());
    }
}
