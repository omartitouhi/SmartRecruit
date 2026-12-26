package com.smartrecruit.dashboard.controller;

import com.smartrecruit.dashboard.support.AbstractUpstreamIntegrationTest;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.nullValue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** BE-DASH-06: trends of the platform and of a company. */
class TrendsIntegrationTest extends AbstractUpstreamIntegrationTest {

    private static final String TRENDS = "/internal/v1/applications/trends";
    private static final String GLOBAL = "/api/v1/dashboard/stats/global/trends";
    private static final String COMPANY = "/api/v1/dashboard/stats/company/{id}/trends";

    private final UUID companyId = UUID.randomUUID();
    private final UUID recruiterId = UUID.randomUUID();

    @BeforeEach
    void upstream() {
        FAKE.respond("GET", TRENDS, 200, """
                {"from": "2026-10-05", "to": "2026-10-11", "unit": "DAY", "received": 3, "previousReceived": 1,
                 "points": [{"start": "2026-10-05", "received": 3}],
                 "steps": [{"status": "RECEIVED", "averageDays": 2.5, "left": 2}],
                 "sources": [{"source": null, "received": 3, "interviews": 1, "hired": 0, "averageScore": null}]}""");
        FAKE.respond("GET", "/internal/v1/companies/by-member/" + recruiterId, 200,
                "{\"id\": \"%s\", \"name\": \"Acme\", \"logoUrl\": null}".formatted(companyId));
    }

    @Test
    void anAdminSeesThePlatformAndAnyCompany() throws Exception {
        asAdmin(get(GLOBAL).param("from", "2026-10-05").param("to", "2026-10-11")).andExpect(status().isOk())
                .andExpect(jsonPath("$.unit").value("DAY"))
                .andExpect(jsonPath("$.points[0].start").value("2026-10-05"))
                .andExpect(jsonPath("$.steps[0].averageDays").value(2.5))
                .andExpect(jsonPath("$.sources[0].source").value(nullValue()));
        assertThat(FAKE.callsTo("GET", TRENDS).getFirst().target()).contains("from=2026-10-05", "to=2026-10-11").doesNotContain("companyId");
        asAdmin(get(COMPANY, UUID.randomUUID())).andExpect(status().isOk());
    }

    @Test
    void aRecruiterSeesOnlyTheirCompany() throws Exception {
        perform(get(COMPANY, companyId), recruiterId, "RECRUITER").andExpect(status().isOk()).andExpect(jsonPath("$.received").value(3));
        assertThat(FAKE.callsTo("GET", TRENDS).getFirst().target()).contains("companyId=" + companyId);
        perform(get(COMPANY, UUID.randomUUID()), recruiterId, "RECRUITER").andExpect(status().isForbidden());
        perform(get(GLOBAL), recruiterId, "RECRUITER").andExpect(status().isForbidden());
    }

    @Test
    void aReversedPeriodIs400AndAServiceDownIs502() throws Exception {
        asAdmin(get(GLOBAL).param("from", "2026-10-12").param("to", "2026-10-11")).andExpect(status().isBadRequest());
        FAKE.respond("GET", TRENDS, 500, "boom");
        asAdmin(get(GLOBAL)).andExpect(status().isBadGateway());
    }
}
