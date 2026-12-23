package com.smartrecruit.application.calendar;

import com.jayway.jsonpath.JsonPath;
import com.smartrecruit.application.model.Application;
import com.smartrecruit.application.model.ApplicationStatus;
import com.smartrecruit.application.model.Interview;
import com.smartrecruit.application.model.InterviewMode;
import com.smartrecruit.application.model.InterviewStatus;
import com.smartrecruit.application.model.Notification;
import com.smartrecruit.application.support.FakeServices;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** BE-INT-04 — interviews mirrored in the recruiters' Google / Outlook calendars. */
class InterviewCalendarSyncIntegrationTest extends CalendarTestSupport {

    @Autowired
    private InterviewCalendarSync sync;

    private final UUID recruiterId = UUID.randomUUID();
    private final UUID companyId = UUID.randomUUID();
    private final UUID candidateId = UUID.randomUUID();
    private final UUID jobId = UUID.randomUUID();
    private final Instant start = Instant.now().plus(2, ChronoUnit.DAYS).truncatedTo(ChronoUnit.HOURS);

    @BeforeEach
    void stubs() {
        stubCompanyOf(recruiterId, companyId);
        stubJob(jobId, companyId, "PUBLISHED", Instant.parse("2026-01-01T00:00:00Z"));
        FakeServices.on("POST /internal/v1/audit-events", 201, "");
        FakeServices.on("GET /internal/v1/companies/" + companyId + "/members", 200, "[\"%s\"]".formatted(recruiterId));
    }

    private Application interview(InterviewStatus status, Instant at, UUID proposedBy) {
        return applications.save(Application.builder().id(UUID.randomUUID()).jobId(jobId).candidateId(candidateId)
                .companyId(companyId).status(ApplicationStatus.INTERVIEW).appliedAt(Instant.now())
                .interview(Interview.builder().scheduledAt(at).durationMinutes(45).mode(InterviewMode.VIDEO)
                        .location(null).status(status).proposedBy(proposedBy).build())
                .build());
    }

    private CalendarConnection google() {
        return calendarConnections.findByUserIdAndProvider(recruiterId, CalendarProvider.GOOGLE).orElseThrow();
    }

    @Test
    void endToEndConfirmCreatesTheEventThenRescheduleUpdatesAndCancelDeletesIt() throws Exception {
        connect(recruiterId, "google", GOOGLE_TOKEN, tokens("access-1", "refresh-1", 3600, "rh@acme.test"));
        ProviderStub.on("POST " + GOOGLE_EVENTS, 200, "{\"id\":\"evt-1\",\"status\":\"confirmed\"}");
        ProviderStub.on("PUT " + GOOGLE_EVENTS + "/evt-1", 200, "{\"id\":\"evt-1\"}");
        ProviderStub.on("DELETE " + GOOGLE_EVENTS + "/evt-1", 204, "");
        Application application = applications.save(Application.builder().id(UUID.randomUUID()).jobId(jobId)
                .candidateId(candidateId).companyId(companyId).status(ApplicationStatus.INTERVIEW).appliedAt(Instant.now()).build());
        String base = "/api/v1/applications/" + application.getId() + "/interview";

        String proposal = mockMvc.perform(as(post(base), recruiterId, "RECRUITER").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"slots\":[\"%s\"],\"durationMinutes\":45,\"mode\":\"VIDEO\",\"location\":\"https://meet.example/abc\"}"
                                .formatted(start)))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        String slotId = JsonPath.read(proposal, "$.interview.slots[0].id");
        mockMvc.perform(as(post(base + "/confirm"), candidateId, "CANDIDATE").contentType(MediaType.APPLICATION_JSON)
                .content("{\"slotId\":\"%s\"}".formatted(slotId))).andExpect(status().isOk());

        ProviderStub.await(() -> eventLinks.findByApplicationId(application.getId()).size() == 1);
        ProviderStub.Call created = ProviderStub.calls("POST " + GOOGLE_EVENTS).getFirst();
        assertThat(created.authorization()).isEqualTo("Bearer access-1");
        assertThat(created.body()).contains("\"summary\":\"Entretien SmartRecruit – Dev Java\"")
                .contains("\"location\":\"https://meet.example/abc\"")
                .contains("\"dateTime\":\"" + start + "\"")
                .contains("\"dateTime\":\"" + start.plus(45, ChronoUnit.MINUTES) + "\"")
                .contains("http://frontend.test/recruiter/jobs/" + jobId + "/candidates")
                .doesNotContain(candidateId.toString());
        assertThat(eventLinks.findByApplicationId(application.getId()).getFirst().getExternalEventId()).isEqualTo("evt-1");

        mockMvc.perform(as(put(base), recruiterId, "RECRUITER").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"scheduledAt\":\"%s\",\"durationMinutes\":30,\"mode\":\"PHONE\"}".formatted(start.plus(1, ChronoUnit.DAYS))))
                .andExpect(status().isOk());
        ProviderStub.await(() -> ProviderStub.calls("PUT " + GOOGLE_EVENTS + "/evt-1").size() == 1);
        assertThat(ProviderStub.calls("PUT " + GOOGLE_EVENTS + "/evt-1").getFirst().body())
                .contains("\"dateTime\":\"" + start.plus(1, ChronoUnit.DAYS) + "\"").contains("\"location\":\"téléphone\"");

        mockMvc.perform(as(delete(base), recruiterId, "RECRUITER")).andExpect(status().isOk());
        ProviderStub.await(() -> eventLinks.findByApplicationId(application.getId()).isEmpty());
        assertThat(ProviderStub.calls("DELETE " + GOOGLE_EVENTS + "/evt-1")).singleElement()
                .satisfies(call -> assertThat(call.authorization()).isEqualTo("Bearer access-1"));
    }

    @Test
    void reProposalRemovesTheConfirmedEvent() throws Exception {
        connect(recruiterId, "google", GOOGLE_TOKEN, tokens("access-1", "refresh-1", 3600, "rh@acme.test"));
        Application application = interview(InterviewStatus.PROPOSED, null, recruiterId);
        eventLinks.save(CalendarEventLink.builder().id(UUID.randomUUID()).applicationId(application.getId())
                .userId(recruiterId).provider(CalendarProvider.GOOGLE).externalEventId("evt-old").build());
        ProviderStub.on("DELETE " + GOOGLE_EVENTS + "/evt-old", 410, "");

        sync.sync(application.getId(), recruiterId);

        assertThat(ProviderStub.calls("DELETE " + GOOGLE_EVENTS + "/evt-old")).hasSize(1);
        assertThat(eventLinks.findByApplicationId(application.getId())).isEmpty();
    }

    @Test
    void outlookEventUsesGraphFormatAndPatchesOnUpdate() {
        UUID applicationId = interview(InterviewStatus.CONFIRMED, start, recruiterId).getId();
        connectQuietly("outlook", MS_TOKEN, tokens("ms-access", "ms-refresh", 3600, "rh@contoso.test"));
        ProviderStub.on("POST " + MS_EVENTS, 201, "{\"id\":\"AAMk-1\"}");
        ProviderStub.on("PATCH " + MS_EVENTS + "/AAMk-1", 200, "{\"id\":\"AAMk-1\"}");

        sync.sync(applicationId, null);
        sync.sync(applicationId, null);

        ProviderStub.Call created = ProviderStub.calls("POST " + MS_EVENTS).getFirst();
        assertThat(created.authorization()).isEqualTo("Bearer ms-access");
        String graphStart = start.toString().replace("Z", "");
        assertThat(created.body()).contains("\"subject\":\"Entretien SmartRecruit – Dev Java\"")
                .contains("\"dateTime\":\"" + graphStart + "\"").contains("\"timeZone\":\"UTC\"")
                .contains("\"displayName\":\"http://frontend.test/interviews/" + applicationId + "\"").contains("\"contentType\":\"text\"");
        assertThat(ProviderStub.calls("PATCH " + MS_EVENTS + "/AAMk-1")).hasSize(1);
    }

    @Test
    void eventDeletedByTheRecruiterIsCreatedAgain() {
        UUID applicationId = interview(InterviewStatus.CONFIRMED, start, recruiterId).getId();
        connectQuietly("google", GOOGLE_TOKEN, tokens("access-1", "refresh-1", 3600, "rh@acme.test"));
        eventLinks.save(CalendarEventLink.builder().id(UUID.randomUUID()).applicationId(applicationId)
                .userId(recruiterId).provider(CalendarProvider.GOOGLE).externalEventId("evt-gone").build());
        ProviderStub.on("PUT " + GOOGLE_EVENTS + "/evt-gone", 404, "{\"error\":{\"code\":404}}");
        ProviderStub.on("POST " + GOOGLE_EVENTS, 200, "{\"id\":\"evt-new\"}");

        sync.sync(applicationId, null);

        assertThat(eventLinks.findByApplicationId(applicationId)).singleElement()
                .extracting(CalendarEventLink::getExternalEventId).isEqualTo("evt-new");
    }

    @Test
    void expiredAccessTokenIsRefreshedFirst() {
        UUID applicationId = interview(InterviewStatus.CONFIRMED, start, recruiterId).getId();
        connectQuietly("google", GOOGLE_TOKEN, tokens("stale", "refresh-1", 0, "rh@acme.test"));
        ProviderStub.reset();
        ProviderStub.on(GOOGLE_TOKEN, 200, "{\"access_token\":\"fresh\",\"expires_in\":3600}");
        ProviderStub.on("POST " + GOOGLE_EVENTS, 200, "{\"id\":\"evt-1\"}");

        sync.sync(applicationId, null);

        assertThat(ProviderStub.calls(GOOGLE_TOKEN).getFirst().form())
                .containsEntry("grant_type", "refresh_token").containsEntry("refresh_token", "refresh-1");
        assertThat(ProviderStub.calls("POST " + GOOGLE_EVENTS).getFirst().authorization()).isEqualTo("Bearer fresh");
        CalendarConnection connection = google();
        assertThat(connection.getStatus()).isEqualTo(CalendarConnectionStatus.CONNECTED);
        assertThat(connection.getAccessTokenExpiresAt()).isAfter(Instant.now().plusSeconds(3000));
        // the refresh answer had no refresh_token: the previous one is kept
        ProviderStub.reset();
        ProviderStub.on(GOOGLE_TOKEN, 200, "{\"access_token\":\"fresher\",\"expires_in\":3600}");
        connection.setAccessTokenExpiresAt(Instant.now());
        calendarConnections.save(connection);
        ProviderStub.on("PUT " + GOOGLE_EVENTS + "/evt-1", 200, "{}");
        sync.sync(applicationId, null);
        assertThat(ProviderStub.calls(GOOGLE_TOKEN).getFirst().form()).containsEntry("refresh_token", "refresh-1");
    }

    @Test
    void refusedRefreshMarksTheConnectionToReconnectAndNotifiesOnce() throws Exception {
        UUID applicationId = interview(InterviewStatus.CONFIRMED, start, recruiterId).getId();
        connectQuietly("google", GOOGLE_TOKEN, tokens("stale", "refresh-1", 0, "rh@acme.test"));
        ProviderStub.on(GOOGLE_TOKEN, 400, "{\"error\":\"invalid_grant\"}");

        sync.sync(applicationId, null);
        assertThat(google().getStatus()).isEqualTo(CalendarConnectionStatus.NEEDS_RECONNECT);
        sync.sync(applicationId, recruiterId);

        assertThat(ProviderStub.calls("POST " + GOOGLE_EVENTS)).isEmpty();
        List<Notification> sent = notifications.findAll().stream()
                .filter(notification -> notification.getType().equals("CALENDAR_RECONNECT_REQUIRED")).toList();
        assertThat(sent).singleElement().satisfies(notification -> {
            assertThat(notification.getUserId()).isEqualTo(recruiterId);
            assertThat(notification.getLink()).isEqualTo("/recruiter/profile");
            assertThat(notification.getMessage()).contains("Google Agenda");
        });
        mockMvc.perform(as(get("/api/v1/calendar/connections"), recruiterId, "RECRUITER"))
                .andExpect(jsonPath("$[0].status").value("NEEDS_RECONNECT"))
                .andExpect(jsonPath("$[0].accountEmail").value("rh@acme.test"));
    }

    @Test
    void tokenRefusedByTheApiEvenAfterRefreshNeedsReconnect() {
        UUID applicationId = interview(InterviewStatus.CONFIRMED, start, recruiterId).getId();
        connectQuietly("google", GOOGLE_TOKEN, tokens("revoked", "refresh-1", 3600, "rh@acme.test"));
        ProviderStub.on(GOOGLE_TOKEN, 200, "{\"access_token\":\"refreshed\",\"expires_in\":3600}");
        ProviderStub.on("POST " + GOOGLE_EVENTS, 401, "{\"error\":{\"code\":401}}");

        sync.sync(applicationId, null);

        assertThat(ProviderStub.calls("POST " + GOOGLE_EVENTS)).extracting(ProviderStub.Call::authorization)
                .containsExactly("Bearer revoked", "Bearer refreshed");
        assertThat(google().getStatus()).isEqualTo(CalendarConnectionStatus.NEEDS_RECONNECT);
        assertThat(eventLinks.findByApplicationId(applicationId)).isEmpty();
    }

    @Test
    void missingRefreshTokenNeedsReconnect() {
        UUID applicationId = interview(InterviewStatus.CONFIRMED, start, recruiterId).getId();
        connectQuietly("google", GOOGLE_TOKEN, "{\"access_token\":\"a\",\"expires_in\":0}");

        sync.sync(applicationId, null);

        assertThat(google().getStatus()).isEqualTo(CalendarConnectionStatus.NEEDS_RECONNECT);
    }

    @Test
    void providerOutageIsLoggedAndRetriedAtTheNextChange() {
        UUID applicationId = interview(InterviewStatus.CONFIRMED, start, recruiterId).getId();
        connectQuietly("google", GOOGLE_TOKEN, tokens("access-1", "refresh-1", 3600, "rh@acme.test"));
        ProviderStub.on("POST " + GOOGLE_EVENTS, 503, "");

        sync.sync(applicationId, null);
        assertThat(eventLinks.findByApplicationId(applicationId)).isEmpty();
        assertThat(google().getStatus()).isEqualTo(CalendarConnectionStatus.CONNECTED);

        ProviderStub.on("POST " + GOOGLE_EVENTS, 200, "{}");
        sync.sync(applicationId, null);
        assertThat(eventLinks.findByApplicationId(applicationId)).isEmpty();

        ProviderStub.on("POST " + GOOGLE_EVENTS, 200, "{\"id\":\"evt-1\"}");
        sync.sync(applicationId, null);
        assertThat(eventLinks.findByApplicationId(applicationId)).hasSize(1);
    }

    @Test
    void deletionIsKeptForLaterWhenTheConnectionNeedsReconnectAndDroppedWhenDisconnected() {
        Application application = interview(InterviewStatus.CANCELLED, null, recruiterId);
        connectQuietly("google", GOOGLE_TOKEN, tokens("access-1", "refresh-1", 3600, "rh@acme.test"));
        CalendarConnection connection = google();
        connection.setStatus(CalendarConnectionStatus.NEEDS_RECONNECT);
        calendarConnections.save(connection);
        eventLinks.save(CalendarEventLink.builder().id(UUID.randomUUID()).applicationId(application.getId())
                .userId(recruiterId).provider(CalendarProvider.GOOGLE).externalEventId("evt-1").build());
        eventLinks.save(CalendarEventLink.builder().id(UUID.randomUUID()).applicationId(application.getId())
                .userId(UUID.randomUUID()).provider(CalendarProvider.OUTLOOK).externalEventId("orphan").build());

        sync.sync(application.getId(), recruiterId);

        assertThat(eventLinks.findByApplicationId(application.getId())).singleElement()
                .extracting(CalendarEventLink::getExternalEventId).isEqualTo("evt-1");
        assertThat(ProviderStub.calls("DELETE " + GOOGLE_EVENTS + "/evt-1")).isEmpty();
    }

    @Test
    void failedDeletionKeepsTheLink() {
        Application application = interview(InterviewStatus.CANCELLED, null, recruiterId);
        connectQuietly("google", GOOGLE_TOKEN, tokens("access-1", "refresh-1", 3600, "rh@acme.test"));
        eventLinks.save(CalendarEventLink.builder().id(UUID.randomUUID()).applicationId(application.getId())
                .userId(recruiterId).provider(CalendarProvider.GOOGLE).externalEventId("evt-1").build());
        ProviderStub.on("DELETE " + GOOGLE_EVENTS + "/evt-1", 500, "");

        sync.sync(application.getId(), recruiterId);

        assertThat(eventLinks.findByApplicationId(application.getId())).hasSize(1);
    }

    @Test
    void unknownApplicationOrRecruiterWithoutCalendarDoesNothing() {
        sync.sync(UUID.randomUUID(), recruiterId);
        UUID applicationId = interview(InterviewStatus.CONFIRMED, start, null).getId();
        FakeServices.on("GET /internal/v1/jobs/" + jobId, 500, "");
        sync.sync(applicationId, recruiterId);
        assertThat(ProviderStub.calls("POST " + GOOGLE_EVENTS)).isEmpty();
    }

    @Test
    void eventTitleWithoutJobTitleWhenJobServiceFails() {
        UUID applicationId = interview(InterviewStatus.CONFIRMED, start, recruiterId).getId();
        connectQuietly("google", GOOGLE_TOKEN, tokens("access-1", "refresh-1", 3600, "rh@acme.test"));
        FakeServices.on("GET /internal/v1/jobs/" + jobId, 500, "");
        ProviderStub.on("POST " + GOOGLE_EVENTS, 200, "{\"id\":\"evt-1\"}");

        sync.sync(applicationId, null);

        assertThat(ProviderStub.calls("POST " + GOOGLE_EVENTS).getFirst().body())
                .contains("\"summary\":\"Entretien SmartRecruit\"");
    }

    private void connectQuietly(String provider, String tokenRoute, String answer) {
        try {
            connect(recruiterId, provider, tokenRoute, answer);
        } catch (Exception e) {
            throw new AssertionError(e);
        }
    }
}
