package com.smartrecruit.dashboard.controller;

import com.smartrecruit.dashboard.client.JobServiceClient;
import com.smartrecruit.dashboard.service.StatsService;
import com.smartrecruit.dashboard.support.AbstractUpstreamIntegrationTest;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** BE-DASH-05: GET /api/v1/dashboard/stats/market, cached one hour by place. */
class MarketStatsIntegrationTest extends AbstractUpstreamIntegrationTest {

    private static final String URL = "/api/v1/dashboard/stats/market";
    private static final String UPSTREAM = "/internal/v1/jobs/market";

    @Autowired
    private JobServiceClient jobClient;

    /** The cache outlives a test: each one uses its own place. */
    private final String place = "ville-" + UUID.randomUUID();

    private void offers(int count) {
        FAKE.respond("GET", UPSTREAM, 200, """
                {"offers": %d, "skills": [{"name": "Java", "offers": 4}], "contracts": [], "cities": []}""".formatted(count));
    }

    @Test
    void everySignedInUserReadsTheMarketAndOnePlaceIsFetchedOnce() throws Exception {
        offers(7);
        for (String role : List.of("CANDIDATE", "RECRUITER", "ADMIN")) {
            perform(get(URL).param("location", " " + place.toUpperCase() + " "), UUID.randomUUID(), role)
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.offers").value(7))
                    .andExpect(jsonPath("$.skills[0].name").value("Java"));
        }
        assertThat(FAKE.callsTo("GET", UPSTREAM)).singleElement()
                .satisfies(call -> assertThat(call.target()).endsWith("?location=" + place));
        mockMvc.perform(get(URL)).andExpect(status().isUnauthorized());
    }

    @Test
    void aFailureIsNotCached() throws Exception {
        FAKE.respond("GET", UPSTREAM, 500, "boom");
        asAdmin(get(URL).param("location", place)).andExpect(status().isBadGateway());

        offers(3);
        asAdmin(get(URL).param("location", place)).andExpect(status().isOk()).andExpect(jsonPath("$.offers").value(3));
    }

    @Test
    void aPlaceIsLimitedTo100Characters() throws Exception {
        asAdmin(get(URL).param("location", "x".repeat(101))).andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.message").value("Le lieu ne doit pas dépasser 100 caractères"));
        assertThat(FAKE.calls()).isEmpty();
        offers(1);
        asAdmin(get(URL).param("location", "x".repeat(100))).andExpect(status().isOk());
    }

    @Test
    void figuresAreFetchedAgainAfterAnHourAndTheCacheStaysBounded() {
        Instant[] now = {Instant.parse("2026-10-17T10:00:00Z")};
        StatsService stats = new StatsService(null, null, jobClient, null, new Clock() {
            @Override
            public ZoneId getZone() {
                return ZoneOffset.UTC;
            }

            @Override
            public Clock withZone(ZoneId zone) {
                return this;
            }

            @Override
            public Instant instant() {
                return now[0];
            }
        });
        offers(1);
        assertThat(stats.market(null).offers()).isEqualTo(1);
        offers(2);
        now[0] = now[0].plusSeconds(3599);
        assertThat(stats.market("  ").offers()).isEqualTo(1);
        now[0] = now[0].plusSeconds(1);
        assertThat(stats.market("").offers()).isEqualTo(2);

        // 500 places are kept; one more empties the cache
        offers(3);
        for (int i = 0; i < 500; i++) {
            stats.market("p" + i);
        }
        assertThat(stats.market("").offers()).isEqualTo(3);
    }
}
