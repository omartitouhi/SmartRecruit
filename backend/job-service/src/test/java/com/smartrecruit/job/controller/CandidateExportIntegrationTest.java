package com.smartrecruit.job.controller;

import com.smartrecruit.job.model.BadgeLevel;
import com.smartrecruit.job.model.Job;
import com.smartrecruit.job.model.JobStatus;
import com.smartrecruit.job.model.SavedJob;
import com.smartrecruit.job.model.SkillBadge;
import com.smartrecruit.job.repository.SavedJobRepository;
import com.smartrecruit.job.repository.SkillBadgeRepository;
import com.smartrecruit.job.support.JobApiTest;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;

import java.time.Instant;
import java.util.UUID;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** GET /internal/v1/candidates/{id}/export — saved offers and badges for the export of BE-USER-05. */
class CandidateExportIntegrationTest extends JobApiTest {

    private final UUID service = new UUID(0, 0);
    private final UUID candidateId = UUID.randomUUID();

    @Autowired
    private SavedJobRepository savedJobs;

    @Autowired
    private SkillBadgeRepository badges;

    @BeforeEach
    void clean() {
        savedJobs.deleteAll();
        badges.deleteAll();
    }

    private void saved(UUID candidate, UUID jobId, String savedAt) {
        savedJobs.save(SavedJob.builder().id(UUID.randomUUID()).candidateId(candidate).jobId(jobId)
                .savedAt(Instant.parse(savedAt)).build());
    }

    @Test
    void exportsSavedOffersNewestFirstAndBadges() throws Exception {
        Job job = saveJob(UUID.randomUUID(), "Développeur Java", JobStatus.PUBLISHED);
        UUID goneJob = UUID.randomUUID();
        saved(candidateId, job.getId(), "2026-10-01T09:00:00Z");
        saved(candidateId, goneJob, "2026-10-02T09:00:00Z");
        saved(UUID.randomUUID(), job.getId(), "2026-10-03T09:00:00Z");
        badges.save(SkillBadge.builder().id(UUID.randomUUID()).candidateId(candidateId).skill("Java")
                .level(BadgeLevel.EXPERT).score(95).awardedAt(Instant.now()).build());

        mockMvc.perform(get("/internal/v1/candidates/" + candidateId + "/export").with(as(service, "SERVICE")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.savedJobs.length()").value(2))
                .andExpect(jsonPath("$.savedJobs[0].jobId").value(goneJob.toString()))
                .andExpect(jsonPath("$.savedJobs[0].title").doesNotExist())
                .andExpect(jsonPath("$.savedJobs[1].title").value("Développeur Java"))
                .andExpect(jsonPath("$.savedJobs[1].savedAt").value("2026-10-01T09:00:00Z"))
                .andExpect(jsonPath("$.skillBadges.length()").value(1))
                .andExpect(jsonPath("$.skillBadges[0].skill").value("Java"))
                .andExpect(jsonPath("$.skillBadges[0].expired").value(false));
    }

    @Test
    void candidateWithoutDataGetsEmptyLists() throws Exception {
        mockMvc.perform(get("/internal/v1/candidates/" + candidateId + "/export").with(as(service, "SERVICE")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.savedJobs.length()").value(0))
                .andExpect(jsonPath("$.skillBadges.length()").value(0));
    }

    @Test
    void userRolesGet403() throws Exception {
        for (String role : new String[]{"CANDIDATE", "RECRUITER", "ADMIN"}) {
            mockMvc.perform(get("/internal/v1/candidates/" + candidateId + "/export").with(as(candidateId, role)))
                    .andExpect(status().isForbidden());
        }
    }
}
