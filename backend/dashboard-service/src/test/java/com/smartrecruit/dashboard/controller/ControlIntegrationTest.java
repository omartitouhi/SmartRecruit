package com.smartrecruit.dashboard.controller;

import com.jayway.jsonpath.JsonPath;
import com.smartrecruit.dashboard.control.AnnouncementRepository;
import com.smartrecruit.dashboard.control.FeatureSwitchRepository;
import com.smartrecruit.dashboard.model.AuditLogEntry;
import com.smartrecruit.dashboard.repository.AuditLogRepository;
import com.smartrecruit.dashboard.support.AbstractUpstreamIntegrationTest;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

import java.time.Instant;
import java.util.UUID;

import static com.smartrecruit.dashboard.support.SignedRequests.asService;
import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.contains;
import static org.hamcrest.Matchers.hasSize;
import static org.hamcrest.Matchers.nullValue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** BE-CTRL-01, 02: feature switches and announcements. */
class ControlIntegrationTest extends AbstractUpstreamIntegrationTest {

    private static final String FEATURES = "/api/v1/dashboard/admin/control/features";
    private static final String ANNOUNCEMENTS = "/api/v1/dashboard/admin/control/announcements";
    private static final String CURRENT = "/api/v1/dashboard/announcements";

    @Autowired
    private FeatureSwitchRepository switches;

    @Autowired
    private AnnouncementRepository announcements;

    @Autowired
    private AuditLogRepository auditLog;

    @BeforeEach
    void setUp() {
        switches.deleteAll();
        announcements.deleteAll();
        auditLog.deleteAll();
    }

    private static MockHttpServletRequestBuilder json(MockHttpServletRequestBuilder request, String body) {
        return request.contentType(MediaType.APPLICATION_JSON).content(body);
    }

    private ResultActions announce(String message, String audience, Instant start, Instant end) throws Exception {
        return asAdmin(json(post(ANNOUNCEMENTS), "{\"message\":\"%s\",\"tone\":\"INFO\",\"audience\":\"%s\",\"startsAt\":%s,\"endsAt\":%s}"
                .formatted(message, audience, start == null ? null : "\"" + start + "\"", end == null ? null : "\"" + end + "\"")));
    }

    @Test
    void anAdminSwitchesAFeatureAndTheGatewayReadsIt() throws Exception {
        asAdmin(get(FEATURES)).andExpect(status().isOk())
                .andExpect(jsonPath("$", hasSize(12)))
                .andExpect(jsonPath("$[0].key").value("ai-recommendation"))
                .andExpect(jsonPath("$[0].enabled").value(nullValue()));
        mockMvc.perform(asService(get("/internal/v1/features"), verifier)).andExpect(status().isOk()).andExpect(jsonPath("$", org.hamcrest.Matchers.anEmptyMap()));

        asAdmin(json(put(FEATURES + "/mentoring"), "{\"enabled\":false}")).andExpect(status().isOk())
                .andExpect(jsonPath("$.key").value("mentoring")).andExpect(jsonPath("$.enabled").value(false));
        mockMvc.perform(asService(get("/internal/v1/features"), verifier)).andExpect(jsonPath("$.mentoring").value(false));
        asAdmin(json(put(FEATURES + "/mentoring"), "{\"enabled\":true}")).andExpect(status().isOk());

        assertThat(auditLog.findAll()).extracting(AuditLogEntry::getAction).containsExactlyInAnyOrder("FEATURE_DISABLED", "FEATURE_ENABLED");
        assertThat(auditLog.findAll()).extracting(AuditLogEntry::getResourceType).containsOnly("FEATURE_MENTORING");
        asAdmin(json(put(FEATURES + "/unknown"), "{\"enabled\":true}")).andExpect(status().isNotFound());
        asAdmin(json(put(FEATURES + "/mentoring"), "{}")).andExpect(status().isBadRequest());
    }

    @Test
    void everyoneReadsTheAnnouncementsMadeToThem() throws Exception {
        Instant now = Instant.now();
        announce("Pour tous", "ALL", null, null).andExpect(status().isCreated());
        announce("Aux recruteurs", "RECRUITER", now.minusSeconds(60), now.plusSeconds(3600)).andExpect(status().isCreated());
        announce("Plus tard", "ALL", now.plusSeconds(3600), null).andExpect(status().isCreated());

        mockMvc.perform(get(CURRENT)).andExpect(status().isOk()).andExpect(jsonPath("$[*].message", contains("Pour tous")))
                .andExpect(jsonPath("$[0].tone").value("INFO"));
        perform(get(CURRENT), UUID.randomUUID(), "CANDIDATE").andExpect(jsonPath("$", hasSize(1)));
        perform(get(CURRENT), UUID.randomUUID(), "RECRUITER").andExpect(jsonPath("$", hasSize(2)));
        asAdmin(get(CURRENT)).andExpect(jsonPath("$", hasSize(2)));
        String all = asAdmin(get(ANNOUNCEMENTS)).andExpect(jsonPath("$", hasSize(3))).andReturn().getResponse().getContentAsString();

        String later = JsonPath.read(all, "$[0].id");
        asAdmin(delete(ANNOUNCEMENTS + "/" + later)).andExpect(status().isNoContent());
        asAdmin(delete(ANNOUNCEMENTS + "/" + later)).andExpect(status().isNotFound());
    }

    @Test
    void anAnnouncementEndsAfterItStartsAndTheyAreFew() throws Exception {
        announce("Fini avant de commencer", "ALL", null, Instant.now().minusSeconds(5)).andExpect(status().isBadRequest());
        announce(" ", "ALL", null, null).andExpect(status().isBadRequest());
        announce("x".repeat(301), "ALL", null, null).andExpect(status().isBadRequest());
        for (int i = 0; i < 20; i++) {
            announce("Annonce " + i, "ALL", null, null).andExpect(status().isCreated());
        }
        announce("Une de trop", "ALL", null, null).andExpect(status().isConflict());
    }

    @Test
    void theControlCentreIsForAdminsOnly() throws Exception {
        for (String role : new String[]{"CANDIDATE", "RECRUITER"}) {
            perform(get(FEATURES), UUID.randomUUID(), role).andExpect(status().isForbidden());
            perform(json(put(FEATURES + "/mentoring"), "{\"enabled\":false}"), UUID.randomUUID(), role).andExpect(status().isForbidden());
            perform(get(ANNOUNCEMENTS), UUID.randomUUID(), role).andExpect(status().isForbidden());
        }
        asAdmin(get("/internal/v1/features")).andExpect(status().isForbidden());
        mockMvc.perform(get(FEATURES)).andExpect(status().isUnauthorized());
    }
}
