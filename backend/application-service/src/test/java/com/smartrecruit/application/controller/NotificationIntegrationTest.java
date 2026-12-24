package com.smartrecruit.application.controller;

import com.smartrecruit.application.model.Application;
import com.smartrecruit.application.model.ApplicationStatus;
import com.smartrecruit.application.model.Notification;
import com.smartrecruit.application.model.StatusHistoryEntry;
import com.smartrecruit.application.support.ApiTestSupport;
import com.smartrecruit.application.support.FakeServices;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;

import java.time.Instant;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** BE-NOTIF-01 — /api/v1/notifications and the APPLICATION_STATUS_CHANGED notification. */
class NotificationIntegrationTest extends ApiTestSupport {

    private final UUID me = UUID.randomUUID();
    private final UUID recruiterId = UUID.randomUUID();
    private final UUID companyId = UUID.randomUUID();

    @BeforeEach
    void stubs() {
        stubCompanyOf(recruiterId, companyId);
        FakeServices.on("POST /internal/v1/audit-events", 201, "");
    }

    private Notification save(UUID userId, boolean read, Instant at) {
        return notifications.save(Notification.builder().id(UUID.randomUUID()).userId(userId)
                .type("APPLICATION_STATUS_CHANGED").message("m").link("/candidate/applications").read(read)
                .createdAt(at).build());
    }

    @Test
    void statusChangeNotifiesTheCandidateWithALinkToTheirApplications() throws Exception {
        Application application = applications.save(Application.builder().id(UUID.randomUUID()).jobId(UUID.randomUUID())
                .candidateId(me).companyId(companyId).status(ApplicationStatus.RECEIVED)
                .appliedAt(Instant.parse("2026-01-01T00:00:00Z")).build());
        application.getStatusHistory().add(new StatusHistoryEntry(ApplicationStatus.RECEIVED, application.getAppliedAt(), me));
        applications.save(application);

        mockMvc.perform(as(patch("/api/v1/applications/" + application.getId() + "/status"), recruiterId, "RECRUITER")
                .contentType(MediaType.APPLICATION_JSON).content("{\"status\":\"IN_REVIEW\"}")).andExpect(status().isOk());

        mockMvc.perform(as(get("/api/v1/notifications"), me, "CANDIDATE")).andExpect(status().isOk())
                .andExpect(jsonPath("$.content.length()").value(1))
                .andExpect(jsonPath("$.content[0].type").value("APPLICATION_STATUS_CHANGED"))
                .andExpect(jsonPath("$.content[0].link").value("/candidate/applications?id=" + application.getId()))
                .andExpect(jsonPath("$.unreadCount").value(1));
    }

    @Test
    void listsOnlyMyNotificationsNewestFirstAndFiltersUnread() throws Exception {
        save(me, true, Instant.parse("2026-01-01T00:00:00Z"));
        Notification newest = save(me, false, Instant.parse("2026-01-03T00:00:00Z"));
        save(UUID.randomUUID(), false, Instant.parse("2026-01-04T00:00:00Z"));

        mockMvc.perform(as(get("/api/v1/notifications"), me, "CANDIDATE")).andExpect(status().isOk())
                .andExpect(jsonPath("$.content.length()").value(2))
                .andExpect(jsonPath("$.content[0].id").value(newest.getId().toString()))
                .andExpect(jsonPath("$.unreadCount").value(1));

        mockMvc.perform(as(get("/api/v1/notifications?unread=true&page=0&size=20"), me, "CANDIDATE"))
                .andExpect(jsonPath("$.content.length()").value(1))
                .andExpect(jsonPath("$.totalElements").value(1));
    }

    @Test
    void markReadWorksForMineAndReturns404ForSomeoneElses() throws Exception {
        Notification mine = save(me, false, Instant.now());
        Notification theirs = save(UUID.randomUUID(), false, Instant.now());

        mockMvc.perform(as(patch("/api/v1/notifications/" + mine.getId() + "/read"), me, "CANDIDATE"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.read").value(true));
        mockMvc.perform(as(patch("/api/v1/notifications/" + theirs.getId() + "/read"), me, "CANDIDATE"))
                .andExpect(status().isNotFound());

        assertThat(notifications.findById(theirs.getId()).orElseThrow().isRead()).isFalse();
    }

    @Test
    void readAllOnlyTouchesMyNotifications() throws Exception {
        save(me, false, Instant.now());
        save(me, false, Instant.now());
        Notification other = save(UUID.randomUUID(), false, Instant.now());

        mockMvc.perform(as(post("/api/v1/notifications/read-all"), me, "RECRUITER")).andExpect(status().isNoContent());

        assertThat(notifications.countByUserIdAndReadFalse(me)).isZero();
        assertThat(notifications.findById(other.getId()).orElseThrow().isRead()).isFalse();
    }

    @Test
    void requiresAuthentication() throws Exception {
        mockMvc.perform(get("/api/v1/notifications")).andExpect(status().isUnauthorized());
    }
}
