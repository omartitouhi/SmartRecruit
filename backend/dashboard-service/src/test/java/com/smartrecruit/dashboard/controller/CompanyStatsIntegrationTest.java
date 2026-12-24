package com.smartrecruit.dashboard.controller;

import com.smartrecruit.dashboard.support.AbstractUpstreamIntegrationTest;
import org.hamcrest.Matchers;
import org.junit.jupiter.api.Test;

import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** BE-DASH-02 — GET /api/v1/dashboard/stats/company/{id}. */
class CompanyStatsIntegrationTest extends AbstractUpstreamIntegrationTest {

    private static final String URL = "/api/v1/dashboard/stats/company/{id}";

    private final UUID companyId = UUID.randomUUID();
    private final UUID recruiterId = UUID.randomUUID();

    private void membership(UUID memberOf) {
        FAKE.respond("GET", "/internal/v1/companies/by-member/" + recruiterId, 200,
                "{\"id\": \"%s\", \"name\": \"Acme\", \"logoUrl\": null}".formatted(memberOf));
    }

    private void sourcesUp() {
        FAKE.respond("GET", "/internal/v1/jobs/stats", 200,
                "{\"total\": 6, \"draft\": 1, \"published\": 3, \"closed\": 1, \"moderated\": 1, \"closingSoon\": 2}");
        FAKE.respond("GET", "/internal/v1/applications/stats", 200, """
                {"total": 20, "byStatus": {"RECEIVED": 8, "IN_REVIEW": 4, "INTERVIEW": 2, "ACCEPTED": 3, "REJECTED": 3},
                 "averageMatchScore": 66.0, "accepted": 3, "decided": 6, "acceptanceRate": 0.5,
                 "averageDecisionDays": 4.5, "upcomingInterviews": 2}""");
    }

    @Test
    void periodIsForwardedForTheApplicationFiguresAndChecked() throws Exception {
        membership(companyId);
        sourcesUp();

        perform(get(URL, companyId).param("from", "2026-10-01").param("to", "2026-10-31"), recruiterId, "RECRUITER")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.applicationsReceived").value(20));
        assertThat(FAKE.callsTo("GET", "/internal/v1/applications/stats").getFirst().target())
                .contains("companyId=" + companyId, "from=2026-10-01", "to=2026-10-31");

        perform(get(URL, companyId).param("from", "2026-11-01").param("to", "2026-10-31"), recruiterId, "RECRUITER")
                .andExpect(status().isBadRequest());
        perform(get(URL, companyId).param("from", "pas-une-date"), recruiterId, "RECRUITER")
                .andExpect(status().isBadRequest());
    }

    @Test
    void aRecruiterSeesTheirOwnCompanyFigures() throws Exception {
        membership(companyId);
        sourcesUp();

        perform(get(URL, companyId), recruiterId, "RECRUITER")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.publishedJobs").value(3))
                .andExpect(jsonPath("$.applicationsReceived").value(20))
                .andExpect(jsonPath("$.acceptedApplications").value(3))
                .andExpect(jsonPath("$.acceptanceRate").value(0.5))
                .andExpect(jsonPath("$.applicationsByStatus.RECEIVED").value(8))
                .andExpect(jsonPath("$.applicationsByStatus.IN_REVIEW").value(4))
                .andExpect(jsonPath("$.applicationsByStatus.INTERVIEW").value(2))
                .andExpect(jsonPath("$.applicationsByStatus.ACCEPTED").value(3))
                .andExpect(jsonPath("$.applicationsByStatus.REJECTED").value(3))
                .andExpect(jsonPath("$.averageDecisionDays").value(4.5))
                .andExpect(jsonPath("$.upcomingInterviews").value(2))
                .andExpect(jsonPath("$.jobsClosingSoon").value(2));

        assertThat(FAKE.callsTo("GET", "/internal/v1/jobs/stats").getFirst().target())
                .contains("companyId=" + companyId);
        assertThat(FAKE.callsTo("GET", "/internal/v1/applications/stats").getFirst().target())
                .contains("companyId=" + companyId);
    }

    @Test
    void acceptanceRateIsNullWhenNoDecisionWasTaken() throws Exception {
        membership(companyId);
        sourcesUp();
        FAKE.respond("GET", "/internal/v1/applications/stats", 200,
                "{\"total\": 2, \"byStatus\": {\"PENDING\": 2}, \"averageMatchScore\": null, \"accepted\": 0, \"decided\": 0, \"acceptanceRate\": null}");

        perform(get(URL, companyId), recruiterId, "RECRUITER")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.applicationsReceived").value(2))
                .andExpect(jsonPath("$.acceptanceRate").value(Matchers.nullValue()));
    }

    @Test
    void aRecruiterOfAnotherCompanyGets403AndNoFigureIsFetched() throws Exception {
        membership(UUID.randomUUID());
        sourcesUp();

        perform(get(URL, companyId), recruiterId, "RECRUITER").andExpect(status().isForbidden());

        assertThat(FAKE.callsTo("GET", "/internal/v1/jobs/stats")).isEmpty();
        assertThat(FAKE.callsTo("GET", "/internal/v1/applications/stats")).isEmpty();
    }

    @Test
    void aRecruiterWithoutCompanyGets403() throws Exception {
        sourcesUp();

        perform(get(URL, companyId), recruiterId, "RECRUITER").andExpect(status().isForbidden());
    }

    @Test
    void membershipCannotBeVerifiedWhileUserServiceIsDownGives502() throws Exception {
        FAKE.respond("GET", "/internal/v1/companies/by-member/" + recruiterId, 500, "boom");
        sourcesUp();

        perform(get(URL, companyId), recruiterId, "RECRUITER").andExpect(status().isBadGateway());
    }

    @Test
    void anAdminSeesAnyCompanyWithoutMembershipCheck() throws Exception {
        sourcesUp();

        asAdmin(get(URL, companyId))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.publishedJobs").value(3));

        assertThat(FAKE.calls()).noneMatch(call -> call.target().contains("by-member"));
    }

    @Test
    void aSourceDownOnlyNullsItsOwnValues() throws Exception {
        membership(companyId);
        sourcesUp();
        FAKE.respond("GET", "/internal/v1/applications/stats", 500, "boom");

        perform(get(URL, companyId), recruiterId, "RECRUITER")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.publishedJobs").value(3))
                .andExpect(jsonPath("$.applicationsReceived").value(Matchers.nullValue()))
                .andExpect(jsonPath("$.acceptedApplications").value(Matchers.nullValue()))
                .andExpect(jsonPath("$.acceptanceRate").value(Matchers.nullValue()))
                .andExpect(jsonPath("$.applicationsByStatus").value(Matchers.nullValue()))
                .andExpect(jsonPath("$.averageDecisionDays").value(Matchers.nullValue()))
                .andExpect(jsonPath("$.upcomingInterviews").value(Matchers.nullValue()))
                .andExpect(jsonPath("$.jobsClosingSoon").value(2));
    }

    /** EXT-DASH-01: the funnel always lists the five steps, 0 for a step the source did not report. */
    @Test
    void funnelFillsMissingStepsWithZeroAndIgnoresWithdrawn() throws Exception {
        membership(companyId);
        sourcesUp();
        FAKE.respond("GET", "/internal/v1/applications/stats", 200,
                "{\"total\": 2, \"byStatus\": {\"RECEIVED\": 2, \"WITHDRAWN\": 5}, \"averageMatchScore\": null, \"accepted\": 0, \"decided\": 0, \"acceptanceRate\": null}");

        perform(get(URL, companyId), recruiterId, "RECRUITER")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.applicationsByStatus.RECEIVED").value(2))
                .andExpect(jsonPath("$.applicationsByStatus.INTERVIEW").value(0))
                .andExpect(jsonPath("$.applicationsByStatus.REJECTED").value(0))
                .andExpect(jsonPath("$.applicationsByStatus.WITHDRAWN").doesNotExist())
                .andExpect(jsonPath("$.averageDecisionDays").value(Matchers.nullValue()));
    }

    /** EXT-DASH-01: job-service down nulls only the job figures. */
    @Test
    void jobServiceDownNullsClosingSoon() throws Exception {
        membership(companyId);
        sourcesUp();
        FAKE.respond("GET", "/internal/v1/jobs/stats", 500, "boom");

        perform(get(URL, companyId), recruiterId, "RECRUITER")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.publishedJobs").value(Matchers.nullValue()))
                .andExpect(jsonPath("$.jobsClosingSoon").value(Matchers.nullValue()))
                .andExpect(jsonPath("$.upcomingInterviews").value(2));
    }

    @Test
    void candidatesAndAnonymousCallersAreDenied() throws Exception {
        perform(get(URL, companyId), UUID.randomUUID(), "CANDIDATE").andExpect(status().isForbidden());
        mockMvc.perform(get(URL, companyId)).andExpect(status().isUnauthorized());
        mockMvc.perform(get("/api/v1/dashboard/stats/company/not-a-uuid")).andExpect(status().isUnauthorized());
        perform(get("/api/v1/dashboard/stats/company/not-a-uuid"), recruiterId, "RECRUITER")
                .andExpect(status().isBadRequest());
        assertThat(FAKE.calls()).isEmpty();
    }

    /** BE-DASH-03. */
    @Test
    void theFunnelOfTheCompanyOrOfOneOfferIsRelayedToItsMembers() throws Exception {
        String funnel = "/internal/v1/applications/funnel";
        UUID jobId = UUID.randomUUID();
        membership(companyId);
        FAKE.respond("GET", funnel, 200, """
                {"steps": [{"status": "RECEIVED", "reached": 8, "conversionRate": null},
                 {"status": "IN_REVIEW", "reached": 4, "conversionRate": 0.5}], "rejected": 3, "averageTimeToHireDays": 12.5}""");

        perform(get(URL + "/funnel", companyId), recruiterId, "RECRUITER")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.steps[0].conversionRate").value(Matchers.nullValue()))
                .andExpect(jsonPath("$.steps[1].conversionRate").value(0.5))
                .andExpect(jsonPath("$.rejected").value(3))
                .andExpect(jsonPath("$.averageTimeToHireDays").value(12.5));
        asAdmin(get(URL + "/funnel", companyId).param("jobId", jobId.toString())).andExpect(status().isOk());

        assertThat(FAKE.callsTo("GET", funnel)).extracting(call -> call.target().split("\\?")[1])
                .containsExactly("companyId=" + companyId, "companyId=" + companyId + "&jobId=" + jobId);
    }

    @Test
    void theFunnelIsRefusedToOthersAndFailsWithItsSource() throws Exception {
        membership(UUID.randomUUID());
        perform(get(URL + "/funnel", companyId), recruiterId, "RECRUITER").andExpect(status().isForbidden());
        perform(get(URL + "/funnel", companyId), UUID.randomUUID(), "CANDIDATE").andExpect(status().isForbidden());
        assertThat(FAKE.callsTo("GET", "/internal/v1/applications/funnel")).isEmpty();

        FAKE.respond("GET", "/internal/v1/applications/funnel", 503, "");
        asAdmin(get(URL + "/funnel", companyId)).andExpect(status().isBadGateway());
    }

    @Test
    void anOpenEndedPeriodIsAccepted() throws Exception {
        sourcesUp();
        asAdmin(get(URL, companyId).param("from", "2026-10-01")).andExpect(status().isOk());
        asAdmin(get(URL, companyId).param("to", "2026-10-31")).andExpect(status().isOk());

        assertThat(FAKE.callsTo("GET", "/internal/v1/applications/stats")).extracting(call -> call.target().split("&", 2)[1])
                .containsExactly("from=2026-10-01", "to=2026-10-31");
    }

    @Test
    void aSourceThatReportsNoStatusGivesAnEmptyFunnel() throws Exception {
        sourcesUp();
        FAKE.respond("GET", "/internal/v1/applications/stats", 200, "{\"total\": 0, \"accepted\": 0, \"decided\": 0}");

        asAdmin(get(URL, companyId)).andExpect(status().isOk())
                .andExpect(jsonPath("$.applicationsByStatus.RECEIVED").value(0));
    }
}
