package com.smartrecruit.application.controller;

import com.smartrecruit.application.dto.MatchScoreDto;
import com.smartrecruit.application.model.Application;
import com.smartrecruit.application.model.ApplicationNote;
import com.smartrecruit.application.model.ApplicationStatus;
import com.smartrecruit.application.model.Interview;
import com.smartrecruit.application.model.InterviewMode;
import com.smartrecruit.application.model.InterviewSlot;
import com.smartrecruit.application.model.InterviewStatus;
import com.smartrecruit.application.model.Notification;
import com.smartrecruit.application.model.StatusHistoryEntry;
import com.smartrecruit.application.support.ApiTestSupport;
import org.junit.jupiter.api.Test;

import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

import static org.hamcrest.Matchers.not;
import static org.hamcrest.Matchers.containsString;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** GET /internal/v1/candidates/{id}/export — the candidate's data for the export of BE-USER-05. */
class InternalCandidateExportIntegrationTest extends ApiTestSupport {

    private final UUID service = new UUID(0, 0);
    private final UUID candidateId = UUID.randomUUID();
    private final UUID recruiterId = UUID.randomUUID();

    private Application save(UUID candidate, Instant appliedAt, Interview interview) {
        List<StatusHistoryEntry> history = new ArrayList<>(List.of(
                new StatusHistoryEntry(ApplicationStatus.RECEIVED, appliedAt, candidate),
                new StatusHistoryEntry(ApplicationStatus.INTERVIEW, appliedAt.plusSeconds(60), recruiterId,
                        "Votre profil nous intéresse")));
        return applications.save(Application.builder().id(UUID.randomUUID()).jobId(UUID.randomUUID()).candidateId(candidate)
                .companyId(UUID.randomUUID()).status(ApplicationStatus.INTERVIEW).appliedAt(appliedAt)
                .coverLetter("Ma lettre").matchScore(new MatchScoreDto(72.5, List.of()))
                .statusHistory(history).interview(interview).build());
    }

    @Test
    void exportsWhatTheCandidateSeesAndNothingOfTheTeam() throws Exception {
        Instant slot = Instant.parse("2027-01-10T09:00:00Z");
        Application mine = save(candidateId, Instant.parse("2026-10-01T09:00:00Z"),
                Interview.builder().status(InterviewStatus.PROPOSED).durationMinutes(45).mode(InterviewMode.VIDEO)
                        .location("https://meet.example/abc").proposedBy(recruiterId)
                        .slots(List.of(new InterviewSlot(UUID.randomUUID(), slot))).build());
        Application older = save(candidateId, Instant.parse("2026-09-01T09:00:00Z"), null);
        save(UUID.randomUUID(), Instant.parse("2026-10-02T09:00:00Z"), null);
        notes.save(ApplicationNote.builder().id(UUID.randomUUID()).applicationId(mine.getId()).authorId(recruiterId)
                .content("Note privée de l'équipe").rating(2).createdAt(Instant.now()).build());
        notifications.save(Notification.builder().id(UUID.randomUUID()).userId(candidateId).type("STATUS_CHANGED")
                .message("Votre candidature avance").link("/candidate/applications").createdAt(Instant.now()).build());
        notifications.save(Notification.builder().id(UUID.randomUUID()).userId(recruiterId).type("NEW_APPLICATION")
                .message("Autre").link("/recruiter").createdAt(Instant.now()).build());

        mockMvc.perform(as(get("/internal/v1/candidates/" + candidateId + "/export"), service, "SERVICE"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.applications.length()").value(2))
                .andExpect(jsonPath("$.applications[0].id").value(mine.getId().toString()))
                .andExpect(jsonPath("$.applications[1].id").value(older.getId().toString()))
                .andExpect(jsonPath("$.applications[0].coverLetter").value("Ma lettre"))
                .andExpect(jsonPath("$.applications[0].matchScore.score").value(72.5))
                .andExpect(jsonPath("$.applications[0].statusHistory.length()").value(2))
                .andExpect(jsonPath("$.applications[0].statusHistory[1].message").value("Votre profil nous intéresse"))
                .andExpect(jsonPath("$.messages.length()").value(2))
                .andExpect(jsonPath("$.messages[0].applicationId").value(mine.getId().toString()))
                .andExpect(jsonPath("$.interviews.length()").value(1))
                .andExpect(jsonPath("$.interviews[0].status").value("PROPOSED"))
                .andExpect(jsonPath("$.interviews[0].proposedSlots[0]").value("2027-01-10T09:00:00Z"))
                .andExpect(jsonPath("$.notifications.length()").value(1))
                .andExpect(jsonPath("$.notifications[0].message").value("Votre candidature avance"))
                .andExpect(content().string(not(containsString("Note privée"))))
                .andExpect(content().string(not(containsString(recruiterId.toString()))));
    }

    @Test
    void candidateWithoutDataGetsEmptyLists() throws Exception {
        mockMvc.perform(as(get("/internal/v1/candidates/" + candidateId + "/export"), service, "SERVICE"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.applications.length()").value(0))
                .andExpect(jsonPath("$.messages.length()").value(0))
                .andExpect(jsonPath("$.interviews.length()").value(0))
                .andExpect(jsonPath("$.notifications.length()").value(0));
    }

    @Test
    void userRolesGet403() throws Exception {
        for (String role : new String[]{"CANDIDATE", "RECRUITER", "ADMIN"}) {
            mockMvc.perform(as(get("/internal/v1/candidates/" + candidateId + "/export"), candidateId, role))
                    .andExpect(status().isForbidden());
        }
    }
}
