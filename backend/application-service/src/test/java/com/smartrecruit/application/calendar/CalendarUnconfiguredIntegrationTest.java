package com.smartrecruit.application.calendar;

import com.smartrecruit.application.support.ApiTestSupport;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;

import java.util.UUID;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** BE-INT-04 — without any OAuth client the feature is reported unavailable and nothing breaks. */
class CalendarUnconfiguredIntegrationTest extends ApiTestSupport {

    private final UUID recruiterId = UUID.randomUUID();

    @Test
    void providersAreListedAsUnavailable() throws Exception {
        mockMvc.perform(as(get("/api/v1/calendar/connections"), recruiterId, "RECRUITER"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].provider").value("google"))
                .andExpect(jsonPath("$[0].configured").value(false))
                .andExpect(jsonPath("$[0].status").value("UNAVAILABLE"))
                .andExpect(jsonPath("$[1].provider").value("outlook"))
                .andExpect(jsonPath("$[1].status").value("UNAVAILABLE"));
    }

    @Test
    void authorizeAndCallbackAnswer503() throws Exception {
        mockMvc.perform(as(post("/api/v1/calendar/google/authorize"), recruiterId, "RECRUITER"))
                .andExpect(status().isServiceUnavailable())
                .andExpect(jsonPath("$.message").value("Google Agenda n'est pas configuré sur ce serveur"));
        mockMvc.perform(as(post("/api/v1/calendar/outlook/callback"), recruiterId, "RECRUITER")
                        .contentType(MediaType.APPLICATION_JSON).content("{\"code\":\"c\",\"state\":\"s\"}"))
                .andExpect(status().isServiceUnavailable());
        mockMvc.perform(as(delete("/api/v1/calendar/outlook"), recruiterId, "RECRUITER")).andExpect(status().isNoContent());
    }

    @Test
    void unknownProviderIs404() throws Exception {
        mockMvc.perform(as(post("/api/v1/calendar/yahoo/authorize"), recruiterId, "RECRUITER"))
                .andExpect(status().isNotFound());
    }

    @Test
    void onlyRecruitersMayConnectACalendar() throws Exception {
        mockMvc.perform(as(get("/api/v1/calendar/connections"), UUID.randomUUID(), "CANDIDATE"))
                .andExpect(status().isForbidden());
        mockMvc.perform(as(post("/api/v1/calendar/google/authorize"), UUID.randomUUID(), "ADMIN"))
                .andExpect(status().isForbidden());
        mockMvc.perform(get("/api/v1/calendar/connections")).andExpect(status().isUnauthorized());
    }
}
