package com.smartrecruit.application.room;

import com.jayway.jsonpath.JsonPath;
import com.smartrecruit.application.model.Application;
import com.smartrecruit.application.model.ApplicationStatus;
import com.smartrecruit.application.model.Interview;
import com.smartrecruit.application.model.InterviewMode;
import com.smartrecruit.application.model.InterviewStatus;
import com.smartrecruit.application.model.InterviewType;
import com.smartrecruit.application.model.Notification;
import com.smartrecruit.application.support.ApiTestSupport;
import com.smartrecruit.application.support.FakeServices;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.ResultActions;

import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** BE-INT-05 — video room of a confirmed interview. */
@TestPropertySource(properties = {"interview-room.stun-urls=stun:stun.test:3478",
        "interview-room.turn-urls=turn:turn.test:3478", "interview-room.turn-secret=test-turn-secret"})
class InterviewRoomIntegrationTest extends ApiTestSupport {

    private static final String MEDIA = "{\"micOn\":true,\"camOn\":true,\"sharing\":false}";

    @Autowired
    private RoomPeerRepository peers;
    @Autowired
    private RoomMessageRepository messages;
    @Autowired
    private InterviewRoomService rooms;

    private final UUID recruiterId = UUID.randomUUID();
    private final UUID companyId = UUID.randomUUID();
    private final UUID candidateId = UUID.randomUUID();
    private final UUID jobId = UUID.randomUUID();

    @BeforeEach
    void stubs() {
        peers.deleteAll();
        messages.deleteAll();
        stubCompanyOf(recruiterId, companyId);
        stubJob(jobId, companyId, "PUBLISHED", Instant.parse("2026-01-01T00:00:00Z"));
        FakeServices.on("GET /internal/v1/candidates/" + candidateId + "/name", 200,
                "{\"firstName\":\"Amira\",\"lastName\":\"Ben Salah\"}");
        FakeServices.on("GET /internal/v1/companies/" + companyId + "/members", 200, "[\"%s\"]".formatted(recruiterId));
    }

    private Application planned(Instant at, InterviewMode mode, String location, InterviewStatus status) {
        return applications.save(Application.builder().id(UUID.randomUUID()).jobId(jobId).candidateId(candidateId)
                .companyId(companyId).status(ApplicationStatus.INTERVIEW).appliedAt(Instant.now())
                .interview(Interview.builder().scheduledAt(at).durationMinutes(30).mode(mode).location(location)
                        .status(status).type(InterviewType.TECHNICAL).build()).build());
    }

    private Application now() {
        return planned(Instant.now().plus(5, ChronoUnit.MINUTES), InterviewMode.VIDEO, null, InterviewStatus.CONFIRMED);
    }

    private static String room(Application application) {
        return "/api/v1/applications/" + application.getId() + "/interview/room";
    }

    private ResultActions send(UUID user, String role, String path, String body) throws Exception {
        return mockMvc.perform(as(post(path), user, role).contentType(MediaType.APPLICATION_JSON).content(body));
    }

    private String join(Application application, UUID user, String role) throws Exception {
        String body = send(user, role, room(application) + "/peers", MEDIA).andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString();
        return JsonPath.read(body, "$.peerId");
    }

    private ResultActions sync(Application application, UUID user, String role, String peer, String received, long chat) throws Exception {
        return send(user, role, room(application) + "/peers/" + peer + "/sync",
                "{\"media\":%s,\"received\":[%s],\"chatCount\":%d}".formatted(MEDIA, received, chat));
    }

    @Test
    void theTwoSidesMeetExchangeSignalsAndChat() throws Exception {
        Application application = now();
        String recruiter = join(application, recruiterId, "RECRUITER");
        String candidate = join(application, candidateId, "CANDIDATE");

        sync(application, candidateId, "CANDIDATE", candidate, "", 0).andExpect(status().isOk())
                .andExpect(jsonPath("$.participants.length()").value(2))
                .andExpect(jsonPath("$.participants[0].displayName").value("Acme"))
                .andExpect(jsonPath("$.participants[0].me").value(false))
                .andExpect(jsonPath("$.participants[1].displayName").value("Amira Ben Salah"))
                .andExpect(jsonPath("$.participants[1].me").value(true))
                .andExpect(jsonPath("$.chat").doesNotExist());

        // A session description must arrive byte for byte, line breaks and markup included.
        String sdp = "{\\\"sdp\\\":\\\"v=0\\\\r\\\\na=x <b>&amp;\\\"}";
        send(candidateId, "CANDIDATE", room(application) + "/peers/" + candidate + "/signals",
                "{\"to\":\"%s\",\"data\":\"%s\"}".formatted(recruiter, sdp)).andExpect(status().isNoContent());
        send(candidateId, "CANDIDATE", room(application) + "/peers/" + candidate + "/chat",
                "{\"content\":\"Bonjour <script>x</script>\"}").andExpect(status().isNoContent());

        String body = sync(application, recruiterId, "RECRUITER", recruiter, "", 0).andExpect(status().isOk())
                .andExpect(jsonPath("$.signals.length()").value(1))
                .andExpect(jsonPath("$.signals[0].from").value(candidate))
                .andExpect(jsonPath("$.signals[0].data").value("{\"sdp\":\"v=0\\r\\na=x <b>&amp;\"}"))
                .andExpect(jsonPath("$.chat[0].author").value("Amira Ben Salah"))
                .andExpect(jsonPath("$.chat[0].content").value("Bonjour"))
                .andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8);

        // Kept until acknowledged, then gone; the chat is not sent again once shown.
        sync(application, recruiterId, "RECRUITER", recruiter, "", 1).andExpect(jsonPath("$.signals.length()").value(1))
                .andExpect(jsonPath("$.chat").doesNotExist());
        int id = JsonPath.read(body, "$.signals[0].id");
        sync(application, recruiterId, "RECRUITER", recruiter, String.valueOf(id), 1)
                .andExpect(jsonPath("$.signals.length()").value(0));

        mockMvc.perform(as(delete(room(application) + "/peers/" + candidate), candidateId, "CANDIDATE")).andExpect(status().isNoContent());
        sync(application, recruiterId, "RECRUITER", recruiter, "", 1).andExpect(jsonPath("$.participants.length()").value(1));
        send(recruiterId, "RECRUITER", room(application) + "/peers/" + recruiter + "/signals",
                "{\"to\":\"%s\",\"data\":\"x\"}".formatted(candidate)).andExpect(status().isNotFound());
    }

    @Test
    void theRoomDescribesTheInterviewToItsParticipantsOnly() throws Exception {
        Application application = now();
        mockMvc.perform(as(get(room(application)), candidateId, "CANDIDATE")).andExpect(status().isOk())
                .andExpect(jsonPath("$.open").value(true)).andExpect(jsonPath("$.type").value("TECHNICAL"))
                .andExpect(jsonPath("$.jobTitle").value("Dev Java")).andExpect(jsonPath("$.durationMinutes").value(30));

        UUID otherRecruiter = UUID.randomUUID();
        stubCompanyOf(otherRecruiter, UUID.randomUUID());
        for (var stranger : List.of(List.of(UUID.randomUUID(), "CANDIDATE"), List.of(otherRecruiter, "RECRUITER"),
                List.of(UUID.randomUUID(), "ADMIN"))) {
            UUID id = (UUID) stranger.getFirst();
            String role = (String) stranger.getLast();
            mockMvc.perform(as(get(room(application)), id, role)).andExpect(status().isForbidden());
            send(id, role, room(application) + "/peers", MEDIA).andExpect(status().isForbidden());
        }
        mockMvc.perform(as(get("/api/v1/applications/" + UUID.randomUUID() + "/interview/room"), candidateId, "CANDIDATE"))
                .andExpect(status().isNotFound());
    }

    @Test
    void someoneElsesConnectionCannotBeUsed() throws Exception {
        Application application = now();
        String recruiter = join(application, recruiterId, "RECRUITER");
        sync(application, candidateId, "CANDIDATE", recruiter, "", 0).andExpect(status().isNotFound());
        mockMvc.perform(as(delete(room(application) + "/peers/" + recruiter), candidateId, "CANDIDATE")).andExpect(status().isNoContent());
        assertThat(peers.findById(UUID.fromString(recruiter))).isPresent();
    }

    @Test
    void theRoomOpensOnlyAroundAConfirmedInAppInterview() throws Exception {
        Instant soon = Instant.now().plus(5, ChronoUnit.MINUTES);
        for (Application closed : List.of(
                planned(Instant.now().plus(2, ChronoUnit.HOURS), InterviewMode.VIDEO, null, InterviewStatus.CONFIRMED),
                planned(Instant.now().minus(3, ChronoUnit.HOURS), InterviewMode.VIDEO, null, InterviewStatus.CONFIRMED),
                planned(soon, InterviewMode.VIDEO, "https://meet.example/abc", InterviewStatus.CONFIRMED),
                planned(soon, InterviewMode.PHONE, null, InterviewStatus.CONFIRMED),
                planned(null, InterviewMode.VIDEO, null, InterviewStatus.CANCELLED))) {
            send(candidateId, "CANDIDATE", room(closed) + "/peers", MEDIA).andExpect(status().isConflict());
        }
    }

    @Test
    void cancellingClosesTheRoomDuringTheCall() throws Exception {
        Application application = now();
        String candidate = join(application, candidateId, "CANDIDATE");
        mockMvc.perform(as(delete("/api/v1/applications/" + application.getId() + "/interview"), recruiterId, "RECRUITER"))
                .andExpect(status().isOk());
        sync(application, candidateId, "CANDIDATE", candidate, "", 0).andExpect(status().isConflict());
    }

    @Test
    void joiningAgainReplacesTheConnectionAndNotifiesTheOtherSideOnce() throws Exception {
        Application application = now();
        String first = join(application, candidateId, "CANDIDATE");
        join(application, candidateId, "CANDIDATE");

        sync(application, candidateId, "CANDIDATE", first, "", 0).andExpect(status().isNotFound());
        assertThat(peers.findAll()).hasSize(1);
        assertThat(notifications.findAll()).extracting(Notification::getUserId).containsExactly(recruiterId);
        assertThat(notifications.findAll().getFirst().getLink()).isEqualTo("/interviews/" + application.getId());
    }

    @Test
    void aFullRoomRefusesAndAbsentPeopleFreeTheirPlace() throws Exception {
        Application application = now();
        for (int i = 0; i < InterviewRoomService.MAX_PARTICIPANTS; i++) {
            UUID colleague = UUID.randomUUID();
            stubCompanyOf(colleague, companyId);
            join(application, colleague, "RECRUITER");
        }
        send(candidateId, "CANDIDATE", room(application) + "/peers", MEDIA).andExpect(status().isConflict());
        RoomPeer gone = peers.findAll().getFirst();
        gone.setLastSeenAt(Instant.now().minus(1, ChronoUnit.MINUTES));
        peers.save(gone);
        join(application, candidateId, "CANDIDATE");
    }

    @Test
    void turnCredentialsExpireAndAreSigned() throws Exception {
        String body = send(candidateId, "CANDIDATE", room(now()) + "/peers", MEDIA).andReturn().getResponse().getContentAsString();
        assertThat((String) JsonPath.read(body, "$.iceServers[0].urls[0]")).isEqualTo("stun:stun.test:3478");
        String username = JsonPath.read(body, "$.iceServers[1].username");
        assertThat(username).endsWith(":" + candidateId);
        assertThat(Long.parseLong(username.split(":")[0])).isGreaterThan(Instant.now().getEpochSecond());
        assertThat((String) JsonPath.read(body, "$.iceServers[1].credential")).hasSize(28);
    }

    @Test
    void nothingIsKeptAfterADayNorAfterTheAccountIsErased() throws Exception {
        Application application = now();
        String candidate = join(application, candidateId, "CANDIDATE");
        String chat = room(application) + "/peers/" + candidate + "/chat";
        send(candidateId, "CANDIDATE", chat, "{\"content\":\"Bonjour\"}").andExpect(status().isNoContent());
        rooms.purge();
        assertThat(messages.count()).isEqualTo(1);

        RoomMessage old = messages.findAll().getFirst();
        old.setSentAt(Instant.now().minus(25, ChronoUnit.HOURS));
        messages.save(old);
        rooms.purge();
        assertThat(messages.count()).isZero();

        send(candidateId, "CANDIDATE", chat, "{\"content\":\"Bonjour\"}").andExpect(status().isNoContent());
        mockMvc.perform(as(delete("/internal/v1/candidates/" + candidateId + "/data"), UUID.randomUUID(), "SERVICE"))
                .andExpect(status().isNoContent());
        assertThat(messages.count() + peers.count()).isZero();
    }

    @Test
    void theCalendarFilePointsToTheRoomAndTheTypeIsKept() throws Exception {
        Application application = now();
        String ics = mockMvc.perform(as(get("/api/v1/applications/" + application.getId() + "/interview.ics"), candidateId, "CANDIDATE"))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8);
        assertThat(ics.replace("\r\n ", "")).contains("http://frontend.test/interviews/" + application.getId());

        send(recruiterId, "RECRUITER", "/api/v1/applications/" + application.getId() + "/interview",
                "{\"slots\":[\"%s\"],\"mode\":\"VIDEO\",\"type\":\"HR\"}".formatted(Instant.now().plus(1, ChronoUnit.DAYS)))
                .andExpect(status().isOk()).andExpect(jsonPath("$.interview.type").value("HR"));
    }

    /** BE-CODE-04: only someone in the room runs the shared editor, and their code arrives untouched. */
    @Test
    void someoneInTheRoomRunsTheSharedCode() throws Exception {
        Application application = now();
        String peer = join(application, candidateId, "CANDIDATE");
        String run = room(application) + "/peers/" + peer + "/run";
        String body = "{\"language\":\"PYTHON\",\"code\":\"print(1 <b> 2)\",\"input\":\"a<b\"}";
        FakeServices.on("POST /run", 200, "[{\"status\":\"OK\",\"stdout\":\"3\\n\",\"stderr\":\"\",\"durationMs\":40}]");

        send(candidateId, "CANDIDATE", run, body).andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("OK")).andExpect(jsonPath("$.stdout").value("3\n"));
        String sent = FakeServices.calls("POST /run").getFirst().body();
        assertThat(JsonPath.<String>read(sent, "$.code")).isEqualTo("print(1 <b> 2)");
        assertThat(JsonPath.<String>read(sent, "$.inputs[0]")).isEqualTo("a<b");

        send(candidateId, "CANDIDATE", run, body.replace("PYTHON", "BASH")).andExpect(status().isBadRequest());
        send(recruiterId, "RECRUITER", run, body).andExpect(status().isNotFound());
        FakeServices.on("POST /run", 503, "");
        send(candidateId, "CANDIDATE", run, body).andExpect(status().isServiceUnavailable());
        mockMvc.perform(as(delete(room(application) + "/peers/" + peer), candidateId, "CANDIDATE")).andExpect(status().isNoContent());
        send(candidateId, "CANDIDATE", run, body).andExpect(status().isNotFound());
    }
}
