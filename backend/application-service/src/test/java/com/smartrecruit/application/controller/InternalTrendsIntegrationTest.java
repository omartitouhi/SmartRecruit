package com.smartrecruit.application.controller;

import com.smartrecruit.application.dto.MatchScoreDto;
import com.smartrecruit.application.model.Application;
import com.smartrecruit.application.model.ApplicationSource;
import com.smartrecruit.application.model.ApplicationStatus;
import com.smartrecruit.application.model.StatusHistoryEntry;
import com.smartrecruit.application.support.ApiTestSupport;
import org.junit.jupiter.api.Test;
import org.springframework.test.web.servlet.ResultActions;

import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.List;
import java.util.UUID;

import static org.hamcrest.Matchers.hasSize;
import static org.hamcrest.Matchers.nullValue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** BE-DASH-06: GET /internal/v1/applications/trends. */
class InternalTrendsIntegrationTest extends ApiTestSupport {

    private final UUID service = new UUID(0, 0);
    private final UUID acme = UUID.randomUUID();
    private final UUID globex = UUID.randomUUID();

    /** One step every two days, from the day of the application at noon. */
    private void save(UUID company, String day, ApplicationSource source, Double score, ApplicationStatus... path) {
        Instant applied = Instant.parse(day + "T12:00:00Z");
        Application application = Application.builder().id(UUID.randomUUID()).jobId(UUID.randomUUID()).candidateId(UUID.randomUUID())
                .companyId(company).status(path[path.length - 1]).appliedAt(applied).source(source)
                .matchScore(score == null ? null : new MatchScoreDto(score, List.of())).build();
        for (int i = 0; i < path.length; i++) {
            application.getStatusHistory().add(new StatusHistoryEntry(path[i], applied.plus(Duration.ofDays(2L * i)), null));
        }
        applications.save(application);
    }

    private ResultActions trends(String role, UUID company, String from, String to) throws Exception {
        var request = get("/internal/v1/applications/trends");
        if (company != null) {
            request.param("companyId", company.toString());
        }
        if (from != null) {
            request.param("from", from).param("to", to);
        }
        return mockMvc.perform(as(request, service, role));
    }

    @Test
    void countsByWeekWithTheEmptyOnesAndThePeriodBefore() throws Exception {
        save(acme, "2026-10-05", ApplicationSource.PLATFORM, null, ApplicationStatus.RECEIVED);
        save(acme, "2026-10-11", ApplicationSource.PLATFORM, null, ApplicationStatus.RECEIVED);
        save(acme, "2026-10-19", ApplicationSource.PLATFORM, null, ApplicationStatus.RECEIVED);
        save(acme, "2026-10-19", ApplicationSource.PLATFORM, null, ApplicationStatus.RECEIVED, ApplicationStatus.WITHDRAWN);
        save(acme, "2026-10-04", ApplicationSource.PLATFORM, null, ApplicationStatus.RECEIVED);
        save(globex, "2026-10-06", ApplicationSource.PLATFORM, null, ApplicationStatus.RECEIVED);

        trends("SERVICE", acme, "2026-10-05", "2026-10-25").andExpect(status().isOk())
                .andExpect(jsonPath("$.unit").value("WEEK"))
                .andExpect(jsonPath("$.received").value(3))
                .andExpect(jsonPath("$.previousReceived").value(1))
                .andExpect(jsonPath("$.points", hasSize(3)))
                .andExpect(jsonPath("$.points[0].start").value("2026-10-05"))
                .andExpect(jsonPath("$.points[0].received").value(2))
                .andExpect(jsonPath("$.points[1].received").value(0))
                .andExpect(jsonPath("$.points[2].received").value(1));
        trends("SERVICE", null, "2026-10-05", "2026-10-11").andExpect(jsonPath("$.unit").value("DAY"))
                .andExpect(jsonPath("$.points", hasSize(7)))
                .andExpect(jsonPath("$.received").value(3));
    }

    @Test
    void measuresEachStepAndEachSource() throws Exception {
        save(acme, "2026-10-05", ApplicationSource.CAREER_SITE, 80.0, ApplicationStatus.RECEIVED, ApplicationStatus.IN_REVIEW,
                ApplicationStatus.IN_REVIEW, ApplicationStatus.INTERVIEW, ApplicationStatus.ACCEPTED);
        save(acme, "2026-10-06", ApplicationSource.CAREER_SITE, 60.0, ApplicationStatus.RECEIVED, ApplicationStatus.REJECTED);
        save(acme, "2026-10-07", null, null, ApplicationStatus.RECEIVED);

        trends("SERVICE", acme, "2026-10-01", "2026-10-31").andExpect(status().isOk())
                .andExpect(jsonPath("$.steps[0].status").value("RECEIVED"))
                .andExpect(jsonPath("$.steps[0].averageDays").value(2.0))
                .andExpect(jsonPath("$.steps[0].left").value(2))
                // Two stages of the same step make one stay.
                .andExpect(jsonPath("$.steps[1].averageDays").value(4.0))
                .andExpect(jsonPath("$.steps[2].averageDays").value(2.0))
                .andExpect(jsonPath("$.sources", hasSize(2)))
                .andExpect(jsonPath("$.sources[0].source").value("CAREER_SITE"))
                .andExpect(jsonPath("$.sources[0].received").value(2))
                .andExpect(jsonPath("$.sources[0].interviews").value(1))
                .andExpect(jsonPath("$.sources[0].hired").value(1))
                .andExpect(jsonPath("$.sources[0].averageScore").value(70.0))
                .andExpect(jsonPath("$.sources[1].source").value(nullValue()))
                .andExpect(jsonPath("$.sources[1].averageScore").value(nullValue()));
    }

    @Test
    void withoutAPeriodShowsTwelveMonthsEvenWhenEmpty() throws Exception {
        trends("SERVICE", acme, null, null).andExpect(status().isOk())
                .andExpect(jsonPath("$.unit").value("MONTH"))
                .andExpect(jsonPath("$.points", hasSize(12)))
                .andExpect(jsonPath("$.points[11].start").value(LocalDate.now(ZoneOffset.UTC).withDayOfMonth(1).toString()))
                .andExpect(jsonPath("$.steps[0].averageDays").value(nullValue()))
                .andExpect(jsonPath("$.sources", hasSize(0)));
        // Never more than five years, whatever is asked.
        trends("SERVICE", acme, "1900-01-01", "2026-10-31").andExpect(jsonPath("$.from").value("2021-10-31"));
    }

    @Test
    void isInternal() throws Exception {
        trends("RECRUITER", acme, null, null).andExpect(status().isForbidden());
    }
}
