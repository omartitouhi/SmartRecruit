package com.smartrecruit.application.mentoring;

import com.jayway.jsonpath.JsonPath;
import com.smartrecruit.application.mentoring.MentoringSession.Kind;
import com.smartrecruit.application.model.Notification;
import com.smartrecruit.application.room.RoomMessageRepository;
import com.smartrecruit.application.room.RoomPeerRepository;
import com.smartrecruit.application.support.ApiTestSupport;
import com.smartrecruit.application.support.FakeServices;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.test.web.servlet.ResultActions;

import java.time.Duration;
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

/** BE-MENT-01 to 03 — mentors, their slots, the bookings and the video room. */
class MentoringIntegrationTest extends ApiTestSupport {

    private static final String BASE = "/api/v1/mentoring";
    private static final String BOOKING = "{\"kind\":\"MOCK_INTERVIEW\",\"goal\":\"Préparer un entretien de développeur\"}";
    private static final String MEDIA = "{\"micOn\":true,\"camOn\":true,\"sharing\":false}";

    @Autowired
    private MentorProfileRepository profiles;
    @Autowired
    private MentoringSessionRepository sessions;
    @Autowired
    private MentoringScheduler scheduler;
    @Autowired
    private RoomPeerRepository peers;
    @Autowired
    private RoomMessageRepository messages;

    private final UUID mentor = UUID.randomUUID();
    private final UUID company = UUID.randomUUID();
    private final UUID amira = UUID.randomUUID();
    private final UUID youssef = UUID.randomUUID();
    private final Instant tomorrow = Instant.now().plus(1, ChronoUnit.DAYS).truncatedTo(ChronoUnit.SECONDS);

    @BeforeEach
    void accounts() {
        sessions.deleteAll();
        profiles.deleteAll();
        peers.deleteAll();
        messages.deleteAll();
        stubCompanyOf(mentor, company);
        FakeServices.on("GET /api/v1/users/recruiters/" + mentor, 200, "{\"firstName\":\"Leïla\",\"lastName\":\"Trabelsi\"}");
        stubName(amira, "Amira", "Ben Salah");
        stubName(youssef, "Youssef", "Gharbi");
    }

    private ResultActions asMentor(String body) throws Exception {
        return call(put(BASE + "/me"), mentor, "RECRUITER", body);
    }

    private static String profile(boolean active) {
        return "{\"headline\":\"Responsable technique\",\"bio\":\"Dix ans de Java.\",\"topics\":[\"Java\",\" Java \",\"CV\"],\"active\":%s}".formatted(active);
    }

    private UUID slot(Instant startsAt) {
        return sessions.save(MentoringSession.builder().id(UUID.randomUUID()).mentorId(mentor).startsAt(startsAt).durationMinutes(30).build()).getId();
    }

    private UUID booked(Instant startsAt) {
        return sessions.save(MentoringSession.builder().id(UUID.randomUUID()).mentorId(mentor).startsAt(startsAt).durationMinutes(30)
                .candidateId(amira).kind(Kind.ADVICE).goal("Mon CV").bookedAt(Instant.now()).build()).getId();
    }

    private static String slots(int minutes, Instant... starts) {
        return "{\"durationMinutes\":%d,\"startsAt\":[%s]}".formatted(minutes,
                String.join(",", java.util.Arrays.stream(starts).map(s -> "\"" + s + "\"").toList()));
    }

    private List<Notification> toldTo(UUID user) {
        return notifications.findAll().stream().filter(n -> n.getUserId().equals(user)).toList();
    }

    @Test
    void aRecruiterBecomesAMentorAndOffersSlots() throws Exception {
        call(get(BASE + "/me"), mentor, "RECRUITER", null).andExpect(status().isNoContent());
        call(post(BASE + "/me/sessions"), mentor, "RECRUITER", slots(30, tomorrow)).andExpect(status().isConflict());

        asMentor(profile(true)).andExpect(status().isOk()).andExpect(jsonPath("$.name").value("Leïla Trabelsi"))
                .andExpect(jsonPath("$.company").value("Acme")).andExpect(jsonPath("$.topics.length()").value(2))
                .andExpect(jsonPath("$.sessions").value(0));
        call(post(BASE + "/me/sessions"), mentor, "RECRUITER", slots(30, tomorrow, tomorrow.plus(30, ChronoUnit.MINUTES)))
                .andExpect(status().isCreated()).andExpect(jsonPath("$.length()").value(2));

        // A slot over another one, in the past, or too short: nothing is added.
        call(post(BASE + "/me/sessions"), mentor, "RECRUITER", slots(30, tomorrow.plus(2, ChronoUnit.HOURS), tomorrow.plus(45, ChronoUnit.MINUTES)))
                .andExpect(status().isConflict());
        call(post(BASE + "/me/sessions"), mentor, "RECRUITER", slots(30, Instant.now().minusSeconds(60))).andExpect(status().isBadRequest());
        call(post(BASE + "/me/sessions"), mentor, "RECRUITER", slots(5, tomorrow.plus(5, ChronoUnit.HOURS))).andExpect(status().isBadRequest());
        call(get(BASE + "/me/sessions"), mentor, "RECRUITER", null).andExpect(jsonPath("$.length()").value(2))
                .andExpect(jsonPath("$[0].kind").doesNotExist());

        call(get(BASE + "/mentors"), amira, "CANDIDATE", null).andExpect(jsonPath("$[0].name").value("Leïla Trabelsi"))
                .andExpect(jsonPath("$[0].slots.length()").value(2)).andExpect(jsonPath("$[0].rating").doesNotExist());
        // No longer available: out of the list, and no booking through an old page.
        asMentor(profile(false)).andExpect(jsonPath("$.active").value(false));
        call(get(BASE + "/mentors"), amira, "CANDIDATE", null).andExpect(jsonPath("$.length()").value(0));
        call(put(BASE + "/sessions/" + sessions.findAll().getFirst().getId() + "/booking"), amira, "CANDIDATE", BOOKING).andExpect(status().isNotFound());
        call(get(BASE + "/me"), mentor, "RECRUITER", null).andExpect(status().isOk()).andExpect(jsonPath("$.headline").value("Responsable technique"));
    }

    @Test
    void aMentorNeedsACompanyAndAName() throws Exception {
        UUID alone = UUID.randomUUID();
        FakeServices.on("GET /internal/v1/companies/by-member/" + alone, 404, "{}");
        call(put(BASE + "/me"), alone, "RECRUITER", profile(true)).andExpect(status().isForbidden());
        FakeServices.on("GET /api/v1/users/recruiters/" + mentor, 404, "{}");
        asMentor(profile(true)).andExpect(status().isConflict());
        call(put(BASE + "/me"), amira, "CANDIDATE", profile(true)).andExpect(status().isForbidden());
        call(get(BASE + "/mentors"), mentor, "RECRUITER", null).andExpect(status().isForbidden());
    }

    @Test
    void aSlotIsBookedOnceAndGivenBack() throws Exception {
        asMentor(profile(true));
        UUID slot = slot(tomorrow);
        call(put(BASE + "/sessions/" + slot + "/booking"), amira, "CANDIDATE", "{\"kind\":\"ADVICE\",\"goal\":\" \"}").andExpect(status().isBadRequest());
        call(put(BASE + "/sessions/" + slot + "/booking"), amira, "CANDIDATE", BOOKING).andExpect(status().isOk())
                .andExpect(jsonPath("$.mentorName").value("Leïla Trabelsi")).andExpect(jsonPath("$.kind").value("MOCK_INTERVIEW"));
        call(put(BASE + "/sessions/" + slot + "/booking"), youssef, "CANDIDATE", BOOKING).andExpect(status().isConflict());
        assertThat(toldTo(mentor)).extracting(Notification::getType).containsExactly("MENTORING_BOOKED");
        call(get(BASE + "/me/sessions"), mentor, "RECRUITER", null).andExpect(jsonPath("$[0].candidateName").value("Amira Ben Salah"))
                .andExpect(jsonPath("$[0].goal").value("Préparer un entretien de développeur"));

        call(delete(BASE + "/sessions/" + slot + "/booking"), youssef, "CANDIDATE", null).andExpect(status().isNotFound());
        call(delete(BASE + "/sessions/" + slot + "/booking"), amira, "CANDIDATE", null).andExpect(status().isNoContent());
        assertThat(sessions.findById(slot)).get().satisfies(s -> {
            assertThat(s.free()).isTrue();
            assertThat(s.getGoal()).isNull();
        });
        call(put(BASE + "/sessions/" + slot + "/booking"), youssef, "CANDIDATE", BOOKING).andExpect(status().isOk());
    }

    @Test
    void aCandidateCannotHoldTooManySessionsNorTwoAtOnce() throws Exception {
        asMentor(profile(true));
        booked(tomorrow);
        UUID same = slot(tomorrow.plus(10, ChronoUnit.MINUTES));
        call(put(BASE + "/sessions/" + same + "/booking"), amira, "CANDIDATE", BOOKING).andExpect(status().isConflict());
        booked(tomorrow.plus(1, ChronoUnit.DAYS));
        booked(tomorrow.plus(2, ChronoUnit.DAYS));
        UUID fourth = slot(tomorrow.plus(3, ChronoUnit.DAYS));
        call(put(BASE + "/sessions/" + fourth + "/booking"), amira, "CANDIDATE", BOOKING).andExpect(status().isConflict())
                .andExpect(jsonPath("$.message").value("Vous avez déjà 3 séances à venir"));
        UUID past = slot(Instant.now().minusSeconds(60));
        call(put(BASE + "/sessions/" + past + "/booking"), youssef, "CANDIDATE", BOOKING).andExpect(status().isConflict());
    }

    @Test
    void theMentorCallsOffASession() throws Exception {
        asMentor(profile(true));
        UUID free = slot(tomorrow.plus(3, ChronoUnit.HOURS));
        call(delete(BASE + "/me/sessions/" + free), mentor, "RECRUITER", null).andExpect(status().isNoContent());
        assertThat(sessions.existsById(free)).isFalse();

        UUID session = booked(tomorrow);
        call(delete(BASE + "/me/sessions/" + session), UUID.randomUUID(), "RECRUITER", null).andExpect(status().isNotFound());
        call(delete(BASE + "/me/sessions/" + session), mentor, "RECRUITER", null).andExpect(status().isNoContent());
        call(delete(BASE + "/me/sessions/" + session), mentor, "RECRUITER", null).andExpect(status().isNoContent());
        assertThat(toldTo(amira)).extracting(Notification::getType).containsExactly("MENTORING_CANCELLED");
        call(get(BASE + "/bookings"), amira, "CANDIDATE", null).andExpect(jsonPath("$[0].cancelled").value(true));
        call(get(BASE + "/sessions/" + session + "/room"), amira, "CANDIDATE", null).andExpect(status().isConflict());
        call(delete(BASE + "/sessions/" + session + "/booking"), amira, "CANDIDATE", null).andExpect(status().isConflict());
        UUID started = booked(Instant.now().minusSeconds(60));
        call(delete(BASE + "/me/sessions/" + started), mentor, "RECRUITER", null).andExpect(status().isConflict());
    }

    @Test
    void adviceAndRatingFollowTheSession() throws Exception {
        asMentor(profile(true));
        UUID coming = booked(tomorrow);
        call(put(BASE + "/me/sessions/" + coming + "/feedback"), mentor, "RECRUITER", "{\"feedback\":\"Bravo\"}").andExpect(status().isConflict());
        call(put(BASE + "/sessions/" + coming + "/rating"), amira, "CANDIDATE", "{\"rating\":5}").andExpect(status().isConflict());

        UUID held = booked(Instant.now().minus(2, ChronoUnit.HOURS));
        for (String text : List.of("Bravo", "Bravo, soignez vos exemples")) {
            call(put(BASE + "/me/sessions/" + held + "/feedback"), mentor, "RECRUITER", "{\"feedback\":\"" + text + "\"}").andExpect(status().isOk());
        }
        assertThat(toldTo(amira)).extracting(Notification::getType).containsExactly("MENTORING_FEEDBACK");
        call(put(BASE + "/sessions/" + held + "/rating"), amira, "CANDIDATE", "{\"rating\":6}").andExpect(status().isBadRequest());
        call(put(BASE + "/sessions/" + held + "/rating"), amira, "CANDIDATE", "{\"rating\":4,\"comment\":\"Très utile\"}").andExpect(status().isOk())
                .andExpect(jsonPath("$.feedback").value("Bravo, soignez vos exemples")).andExpect(jsonPath("$.ratingComment").value("Très utile"));
        call(get(BASE + "/mentors"), youssef, "CANDIDATE", null).andExpect(jsonPath("$[0].rating").value(4.0))
                .andExpect(jsonPath("$[0].sessions").value(1));
    }

    @Test
    void bothMeetInTheVideoRoom() throws Exception {
        asMentor(profile(true));
        UUID session = booked(Instant.now().plus(5, ChronoUnit.MINUTES));
        String room = BASE + "/sessions/" + session + "/room";
        call(get(room), youssef, "CANDIDATE", null).andExpect(status().isNotFound());
        call(get(room), amira, "CANDIDATE", null).andExpect(status().isOk()).andExpect(jsonPath("$.open").value(true))
                .andExpect(jsonPath("$.otherName").value("Leïla Trabelsi"));
        call(get(room), mentor, "RECRUITER", null).andExpect(jsonPath("$.otherName").value("Amira Ben Salah"));

        String first = JsonPath.read(call(post(room + "/peers"), amira, "CANDIDATE", MEDIA).andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString(), "$.peerId");
        assertThat(toldTo(mentor)).extracting(Notification::getLink).containsExactly("/mentoring/" + session);
        String second = JsonPath.read(call(post(room + "/peers"), mentor, "RECRUITER", MEDIA).andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString(), "$.peerId");
        assertThat(toldTo(amira)).isEmpty();

        call(post(room + "/peers/" + first + "/signals"), amira, "CANDIDATE", "{\"to\":\"" + second + "\",\"data\":\"{}\"}").andExpect(status().isNoContent());
        call(post(room + "/peers/" + first + "/chat"), amira, "CANDIDATE", "{\"content\":\"Bonjour\"}").andExpect(status().isNoContent());
        FakeServices.on("POST /run", 200, "{\"status\":\"OK\",\"stdout\":\"42\",\"stderr\":\"\",\"durationMs\":9}");
        String sync = "{\"media\":%s,\"received\":[],\"chatCount\":0}".formatted(MEDIA);
        call(post(room + "/peers/" + second + "/sync"), mentor, "RECRUITER", sync).andExpect(status().isOk())
                .andExpect(jsonPath("$.participants.length()").value(2)).andExpect(jsonPath("$.participants[1].displayName").value("Leïla Trabelsi"))
                .andExpect(jsonPath("$.signals.length()").value(1)).andExpect(jsonPath("$.chat[0].author").value("Amira Ben Salah"));
        call(post(room + "/peers/" + second + "/run"), youssef, "CANDIDATE", "{\"language\":\"PYTHON\",\"code\":\"print(42)\"}").andExpect(status().isNotFound());
        call(delete(room + "/peers/" + first), amira, "CANDIDATE", null).andExpect(status().isNoContent());
        call(post(room + "/peers/" + second + "/sync"), mentor, "RECRUITER", sync).andExpect(jsonPath("$.participants.length()").value(1));
    }

    @Test
    void bothAreRemindedOnceAndUnusedSlotsAreForgotten() {
        booked(Instant.now().plus(30, ChronoUnit.MINUTES));
        booked(tomorrow);
        slot(Instant.now().plus(40, ChronoUnit.MINUTES));
        scheduler.remind();
        scheduler.remind();
        assertThat(toldTo(amira)).extracting(Notification::getType).containsExactly("MENTORING_REMINDER");
        assertThat(toldTo(mentor)).hasSize(1);

        UUID unused = slot(Instant.now().minus(Duration.ofDays(2)));
        UUID held = booked(Instant.now().minus(Duration.ofDays(2)));
        scheduler.purge();
        assertThat(sessions.existsById(unused)).isFalse();
        assertThat(sessions.existsById(held)).isTrue();
    }

    @Test
    void theAccountOfACandidateIsExportedThenErased() throws Exception {
        asMentor(profile(true));
        UUID coming = booked(tomorrow);
        UUID held = booked(Instant.now().minus(3, ChronoUnit.HOURS));
        UUID service = UUID.randomUUID();
        call(get("/internal/v1/candidates/" + amira + "/export"), service, "SERVICE", null).andExpect(status().isOk())
                .andExpect(jsonPath("$.mentoringSessions.length()").value(2)).andExpect(jsonPath("$.mentoringSessions[0].goal").value("Mon CV"));
        call(delete("/internal/v1/candidates/" + amira + "/data"), service, "SERVICE", null).andExpect(status().isNoContent());
        assertThat(sessions.existsById(held)).isFalse();
        assertThat(sessions.findById(coming)).get().matches(MentoringSession::free);
        assertThat(toldTo(mentor)).extracting(Notification::getType).containsExactly("MENTORING_CANCELLED");
    }
}
