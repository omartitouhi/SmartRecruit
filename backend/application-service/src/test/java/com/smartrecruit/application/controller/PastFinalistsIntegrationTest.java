package com.smartrecruit.application.controller;

import com.smartrecruit.application.model.Application;
import com.smartrecruit.application.model.ApplicationStatus;
import com.smartrecruit.application.model.StatusHistoryEntry;
import com.smartrecruit.application.support.ApiTestSupport;
import com.smartrecruit.application.support.FakeServices;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.test.web.servlet.ResultActions;

import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

import static com.smartrecruit.application.model.ApplicationStatus.ACCEPTED;
import static com.smartrecruit.application.model.ApplicationStatus.INTERVIEW;
import static com.smartrecruit.application.model.ApplicationStatus.IN_REVIEW;
import static com.smartrecruit.application.model.ApplicationStatus.RECEIVED;
import static com.smartrecruit.application.model.ApplicationStatus.REJECTED;
import static com.smartrecruit.application.model.ApplicationStatus.WITHDRAWN;
import static org.hamcrest.Matchers.contains;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** AI-COPILOT-01 — past finalists of a company, read by the copilot of ai-service as the recruiter. */
class PastFinalistsIntegrationTest extends ApiTestSupport {

    private static final Instant APPLIED = Instant.parse("2026-06-01T09:00:00Z");

    private final UUID companyId = UUID.randomUUID();
    private final UUID recruiterId = UUID.randomUUID();
    private final UUID newJob = UUID.randomUUID();
    private final UUID oldJob = UUID.randomUUID();

    @BeforeEach
    void setUp() {
        stubCompanyOf(recruiterId, companyId);
        stubJob(newJob, companyId, "PUBLISHED", APPLIED);
    }

    private Application application(UUID company, UUID candidate, UUID job, int day, ApplicationStatus... steps) {
        List<StatusHistoryEntry> history = new ArrayList<>();
        for (ApplicationStatus step : steps) {
            history.add(new StatusHistoryEntry(step, APPLIED.plusSeconds(history.size()), recruiterId));
        }
        return applications.save(Application.builder().id(UUID.randomUUID()).candidateId(candidate).companyId(company).jobId(job)
                .status(steps[steps.length - 1]).appliedAt(APPLIED.plusSeconds(86_400L * day)).anonymous(true)
                .statusHistory(history).build());
    }

    private ResultActions finalists(UUID user, String role) throws Exception {
        return mockMvc.perform(as(get("/api/v1/applications/past-finalists").param("jobId", newJob.toString()), user, role));
    }

    @Test
    void listsThoseInterviewedThenRejectedElsewhereInTheCompany() throws Exception {
        Application older = application(companyId, UUID.randomUUID(), oldJob, 1, RECEIVED, INTERVIEW, REJECTED);
        UUID withdrew = UUID.randomUUID();
        Application latest = application(companyId, withdrew, oldJob, 2, RECEIVED, INTERVIEW, REJECTED);
        application(companyId, withdrew, newJob, 3, RECEIVED, WITHDRAWN);
        // Never interviewed, still in the running, or interviewed for this very offer.
        application(companyId, UUID.randomUUID(), oldJob, 1, RECEIVED, IN_REVIEW, REJECTED);
        application(companyId, UUID.randomUUID(), oldJob, 1, RECEIVED, INTERVIEW);
        application(companyId, UUID.randomUUID(), newJob, 1, RECEIVED, INTERVIEW, REJECTED);
        // Hired since, or already a candidate for the new offer.
        UUID hired = UUID.randomUUID();
        application(companyId, hired, oldJob, 1, RECEIVED, INTERVIEW, REJECTED);
        application(companyId, hired, UUID.randomUUID(), 1, RECEIVED, INTERVIEW, ACCEPTED);
        UUID applied = UUID.randomUUID();
        application(companyId, applied, oldJob, 1, RECEIVED, INTERVIEW, REJECTED);
        application(companyId, applied, newJob, 1, RECEIVED);
        // Another company.
        application(UUID.randomUUID(), UUID.randomUUID(), oldJob, 1, RECEIVED, INTERVIEW, REJECTED);

        finalists(recruiterId, "RECRUITER").andExpect(status().isOk())
                .andExpect(jsonPath("$[*].id", contains(latest.getId().toString(), older.getId().toString())))
                // They reached the interview: the company already knows who they are.
                .andExpect(jsonPath("$[0].anonymous").value(false));
    }

    @Test
    void isForTheCompanyOfTheOfferOnly() throws Exception {
        UUID stranger = UUID.randomUUID();
        stubCompanyOf(stranger, UUID.randomUUID());
        finalists(stranger, "RECRUITER").andExpect(status().isForbidden());
        finalists(UUID.randomUUID(), "CANDIDATE").andExpect(status().isForbidden());
        FakeServices.on("GET /internal/v1/jobs/" + newJob, 404, "{}");
        finalists(recruiterId, "RECRUITER").andExpect(status().isNotFound());
    }
}
