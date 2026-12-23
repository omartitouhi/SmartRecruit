package com.smartrecruit.application.controller;

import com.smartrecruit.application.model.Application;
import com.smartrecruit.application.model.ApplicationStatus;
import com.smartrecruit.application.model.EventRegistration;
import com.smartrecruit.application.model.Notification;
import com.smartrecruit.application.model.RecruitmentEvent;
import com.smartrecruit.application.repository.EventRegistrationRepository;
import com.smartrecruit.application.repository.RecruitmentEventRepository;
import com.smartrecruit.application.support.ApiTestSupport;
import com.smartrecruit.application.support.FakeServices;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.Arrays;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.not;
import static org.hamcrest.Matchers.nullValue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** BE-EVT-01: recruiting events, their seats and their waiting list. */
class RecruitmentEventIntegrationTest extends ApiTestSupport {

    private static final String EVENTS = "/api/v1/events";
    private static final String LINK = "https://meet.example/room?id=1&region=eu";

    @Autowired
    private RecruitmentEventRepository events;
    @Autowired
    private EventRegistrationRepository registrations;

    private final UUID recruiter = UUID.randomUUID();
    private final UUID company = UUID.randomUUID();
    private final UUID stranger = UUID.randomUUID();
    private final UUID first = UUID.randomUUID();
    private final UUID second = UUID.randomUUID();
    private final UUID third = UUID.randomUUID();
    private final Instant nextWeek = Instant.now().plus(7, ChronoUnit.DAYS).truncatedTo(ChronoUnit.SECONDS);

    @BeforeEach
    void companies() {
        registrations.deleteAll();
        events.deleteAll();
        stubCompanyOf(recruiter, company);
        stubCompanyOf(stranger, UUID.randomUUID());
    }

    private RecruitmentEvent event(int capacity, Instant startsAt) {
        return events.save(RecruitmentEvent.builder().id(UUID.randomUUID()).companyId(company).companyName("Acme").title("Job dating")
                .onlineUrl(LINK).capacity(capacity).startsAt(startsAt).createdAt(Instant.now()).build());
    }

    private RecruitmentEvent cancelledEvent() {
        RecruitmentEvent event = event(1, nextWeek);
        event.setCancelledAt(Instant.now());
        return events.save(event);
    }

    /** Registers the candidates one second apart, in the given order. */
    private void registered(RecruitmentEvent event, UUID... candidates) {
        for (int i = 0; i < candidates.length; i++) {
            registrations.save(EventRegistration.builder().id(UUID.randomUUID()).eventId(event.getId()).candidateId(candidates[i])
                    .registeredAt(Instant.parse("2026-01-01T00:00:00Z").plusSeconds(i)).build());
        }
    }

    private static String body(String title, String location, String url, int capacity, Instant startsAt, UUID... jobs) {
        return ("{\"title\":\"%s\",\"description\":\" \",\"location\":\"%s\",\"onlineUrl\":\"%s\",\"capacity\":%d,"
                + "\"startsAt\":\"%s\",\"jobIds\":[%s]}").formatted(title, location, url, capacity, startsAt,
                String.join(",", Arrays.stream(jobs).map(job -> "\"" + job + "\"").toList()));
    }

    private ResultActions asRecruiter(MockHttpServletRequestBuilder request, String json) throws Exception {
        return call(request, recruiter, "RECRUITER", json);
    }

    private ResultActions register(UUID candidate, RecruitmentEvent event) throws Exception {
        return call(put(EVENTS + "/" + event.getId() + "/registration"), candidate, "CANDIDATE", null);
    }

    private ResultActions unregister(UUID candidate, RecruitmentEvent event) throws Exception {
        return call(delete(EVENTS + "/" + event.getId() + "/registration"), candidate, "CANDIDATE", null);
    }

    private List<UUID> told(String type) {
        return notifications.findAll().stream().filter(n -> n.getType().equals(type)).map(Notification::getUserId).toList();
    }

    @Test
    void createsAnEventOfTheRecruitersCompany() throws Exception {
        UUID job = UUID.randomUUID();
        stubJob(job, company, "PUBLISHED", Instant.now());

        asRecruiter(post(EVENTS), body(" Forum ", " Tunis ", LINK, 30, nextWeek, job, job)).andExpect(status().isCreated())
                .andExpect(jsonPath("$.companyId").value(company.toString()))
                .andExpect(jsonPath("$.companyName").value("Acme"))
                .andExpect(jsonPath("$.title").value("Forum"))
                .andExpect(jsonPath("$.description").value(nullValue()))
                .andExpect(jsonPath("$.location").value("Tunis"))
                .andExpect(jsonPath("$.onlineUrl").value(LINK))
                .andExpect(jsonPath("$.jobIds.length()").value(1))
                .andExpect(jsonPath("$.registered").value(0))
                .andExpect(jsonPath("$.cancelled").value(false));
    }

    @Test
    void offersAreOptional() throws Exception {
        asRecruiter(post(EVENTS), "{\"title\":\"Forum\",\"location\":\"Tunis\",\"capacity\":1,\"startsAt\":\"%s\"}".formatted(nextWeek))
                .andExpect(status().isCreated()).andExpect(jsonPath("$.jobIds.length()").value(0))
                .andExpect(jsonPath("$.online").value(false));
    }

    @Test
    void refusesAnImpossibleEvent() throws Exception {
        UUID foreignJob = UUID.randomUUID();
        stubJob(foreignJob, UUID.randomUUID(), "PUBLISHED", Instant.now());
        for (String json : List.of(
                body("Forum", " ", "", 10, nextWeek),
                body(" ", "Tunis", "", 10, nextWeek),
                body("Forum", "Tunis", "http://meet.example/x", 10, nextWeek),
                body("Forum", "Tunis", "", 0, nextWeek),
                body("Forum", "Tunis", "", 5001, nextWeek),
                body("Forum", "Tunis", "", 10, Instant.now().minusSeconds(60)),
                body("Forum", "Tunis", "", 10, nextWeek, foreignJob),
                body("Forum", "Tunis", "", 10, nextWeek, UUID.randomUUID()))) {
            asRecruiter(post(EVENTS), json).andExpect(status().isBadRequest());
        }
        assertThat(events.count()).isZero();
    }

    @Test
    void aRecruiterWithoutCompanyOrWithoutUserServiceCannotManageEvents() throws Exception {
        UUID alone = UUID.randomUUID();
        call(post(EVENTS), alone, "RECRUITER", body("Forum", "Tunis", "", 10, nextWeek)).andExpect(status().isForbidden());
        call(get(EVENTS + "/company"), alone, "RECRUITER", null).andExpect(status().isForbidden());

        FakeServices.on("GET /internal/v1/companies/by-member/" + alone, 500, "");
        call(get(EVENTS + "/company"), alone, "RECRUITER", null).andExpect(status().isServiceUnavailable());
    }

    @Test
    void anotherCompanyCannotSeeNorChangeTheEvent() throws Exception {
        RecruitmentEvent event = event(1, nextWeek);
        registered(event, first);
        String path = EVENTS + "/" + event.getId();

        call(get(EVENTS + "/company"), stranger, "RECRUITER", null).andExpect(jsonPath("$.length()").value(0));
        call(put(path), stranger, "RECRUITER", body("Autre", "Tunis", "", 10, nextWeek)).andExpect(status().isNotFound());
        call(post(path + "/cancellation"), stranger, "RECRUITER", null).andExpect(status().isNotFound());
        call(get(path + "/registrations"), stranger, "RECRUITER", null).andExpect(status().isNotFound());

        RecruitmentEvent unchanged = events.findById(event.getId()).orElseThrow();
        assertThat(unchanged.getTitle()).isEqualTo("Job dating");
        assertThat(unchanged.getCancelledAt()).isNull();
        assertThat(notifications.count()).isZero();
    }

    @Test
    void eachRoleKeepsToItsOwnEndpoints() throws Exception {
        String path = EVENTS + "/" + event(1, nextWeek).getId();
        String json = body("Forum", "Tunis", "", 10, nextWeek);

        call(get(EVENTS + "/company"), first, "CANDIDATE", null).andExpect(status().isForbidden());
        call(post(EVENTS), first, "CANDIDATE", json).andExpect(status().isForbidden());
        call(put(path), first, "CANDIDATE", json).andExpect(status().isForbidden());
        call(post(path + "/cancellation"), first, "CANDIDATE", null).andExpect(status().isForbidden());
        call(get(path + "/registrations"), first, "CANDIDATE", null).andExpect(status().isForbidden());
        asRecruiter(get(EVENTS), null).andExpect(status().isForbidden());
        asRecruiter(put(path + "/registration"), null).andExpect(status().isForbidden());
        asRecruiter(delete(path + "/registration"), null).andExpect(status().isForbidden());
        mockMvc.perform(get(EVENTS)).andExpect(status().isUnauthorized());
    }

    @Test
    void theCompanySeesItsEventsLatestFirstCancelledOnesIncluded() throws Exception {
        cancelledEvent();
        RecruitmentEvent later = event(1, nextWeek.plus(1, ChronoUnit.DAYS));
        registered(later, first, second, third);

        asRecruiter(get(EVENTS + "/company"), null).andExpect(status().isOk())
                .andExpect(jsonPath("$[0].id").value(later.getId().toString()))
                .andExpect(jsonPath("$[0].registered").value(1)).andExpect(jsonPath("$[0].waiting").value(2))
                .andExpect(jsonPath("$[0].onlineUrl").value(LINK)).andExpect(jsonPath("$[0].myPlace").value(nullValue()))
                .andExpect(jsonPath("$[1].cancelled").value(true));
    }

    @Test
    void candidatesSeeOpenEventsAndOnlyThoseWithASeatGetTheLink() throws Exception {
        call(get(EVENTS), first, "CANDIDATE", null).andExpect(jsonPath("$.length()").value(0));
        registered(event(1, nextWeek), first, second);
        event(1, Instant.now().minusSeconds(60));
        cancelledEvent();

        call(get(EVENTS), first, "CANDIDATE", null).andExpect(jsonPath("$.length()").value(1))
                .andExpect(jsonPath("$[0].myPlace").value("REGISTERED")).andExpect(jsonPath("$[0].onlineUrl").value(LINK));
        call(get(EVENTS), second, "CANDIDATE", null)
                .andExpect(jsonPath("$[0].myPlace").value("WAITING")).andExpect(jsonPath("$[0].onlineUrl").value(nullValue()));
        call(get(EVENTS), third, "CANDIDATE", null).andExpect(jsonPath("$[0].myPlace").value(nullValue()))
                .andExpect(jsonPath("$[0].online").value(true)).andExpect(jsonPath("$[0].onlineUrl").value(nullValue()));
    }

    @Test
    void registeringTwiceKeepsOneSeatAndTheNextOneWaits() throws Exception {
        RecruitmentEvent event = event(1, nextWeek);

        register(first, event).andExpect(status().isOk()).andExpect(jsonPath("$.myPlace").value("REGISTERED"));
        register(first, event).andExpect(jsonPath("$.registered").value(1)).andExpect(jsonPath("$.waiting").value(0));
        register(second, event).andExpect(jsonPath("$.myPlace").value("WAITING")).andExpect(jsonPath("$.waiting").value(1));

        assertThat(registrations.count()).isEqualTo(2);
    }

    @Test
    void nobodyRegistersToAPastCancelledOrUnknownEvent() throws Exception {
        register(first, cancelledEvent()).andExpect(status().isConflict());
        register(first, event(1, Instant.now().minusSeconds(60))).andExpect(status().isConflict());
        call(put(EVENTS + "/" + UUID.randomUUID() + "/registration"), first, "CANDIDATE", null).andExpect(status().isNotFound());
        assertThat(registrations.count()).isZero();
    }

    @Test
    void leavingGivesTheSeatToTheFirstWaitingCandidate() throws Exception {
        RecruitmentEvent event = event(1, nextWeek);
        registered(event, first, second, third);

        unregister(first, event).andExpect(status().isOk()).andExpect(jsonPath("$.myPlace").value(nullValue()))
                .andExpect(jsonPath("$.waiting").value(1));
        unregister(first, event).andExpect(status().isOk());

        assertThat(told("EVENT_SEAT_FREED")).containsExactly(second);
        call(get(EVENTS), second, "CANDIDATE", null).andExpect(jsonPath("$[0].myPlace").value("REGISTERED"));
    }

    @Test
    void leavingTheWaitingListAFreeOrAClosedEventPromotesNobody() throws Exception {
        RecruitmentEvent full = event(1, nextWeek);
        registered(full, first, second, third);
        unregister(third, full).andExpect(jsonPath("$.waiting").value(1));

        RecruitmentEvent free = event(5, nextWeek);
        registered(free, first, second);
        unregister(first, free).andExpect(jsonPath("$.registered").value(1));

        RecruitmentEvent past = event(1, Instant.now().minusSeconds(60));
        registered(past, first, second);
        unregister(first, past).andExpect(status().isOk());

        RecruitmentEvent cancelled = cancelledEvent();
        registered(cancelled, first, second);
        unregister(first, cancelled).andExpect(status().isOk());

        assertThat(told("EVENT_SEAT_FREED")).isEmpty();
    }

    @Test
    void moreSeatsLetTheFirstWaitingCandidatesIn() throws Exception {
        RecruitmentEvent event = event(1, nextWeek);
        registered(event, first, second, third);

        asRecruiter(put(EVENTS + "/" + event.getId()), body("Forum", "Tunis", "", 2, nextWeek)).andExpect(status().isOk())
                .andExpect(jsonPath("$.registered").value(2)).andExpect(jsonPath("$.waiting").value(1));

        assertThat(told("EVENT_SEAT_FREED")).containsExactly(second);
        assertThat(told("EVENT_MOVED")).isEmpty();
    }

    @Test
    void aNewDateIsToldToThoseWhoHaveASeat() throws Exception {
        RecruitmentEvent event = event(1, nextWeek);
        registered(event, first, second);

        asRecruiter(put(EVENTS + "/" + event.getId()), body("Forum", "Tunis", "", 1, nextWeek.plusSeconds(3600)))
                .andExpect(status().isOk());

        assertThat(told("EVENT_MOVED")).containsExactly(first);
    }

    @Test
    void seatsAlreadyTakenCannotBeRemoved() throws Exception {
        RecruitmentEvent event = event(3, nextWeek);
        registered(event, first, second);
        String path = EVENTS + "/" + event.getId();

        asRecruiter(put(path), body("Forum", "Tunis", "", 1, nextWeek)).andExpect(status().isConflict())
                .andExpect(jsonPath("$.message").value("2 personnes ont déjà une place : gardez au moins autant de places"));
        asRecruiter(put(path), body("Forum", "Tunis", "", 2, nextWeek)).andExpect(status().isOk());
    }

    @Test
    void cancellingTellsEveryoneOnceAndClosesTheEvent() throws Exception {
        RecruitmentEvent event = event(1, nextWeek);
        registered(event, first, second);
        String path = EVENTS + "/" + event.getId();

        asRecruiter(post(path + "/cancellation"), null).andExpect(status().isOk()).andExpect(jsonPath("$.cancelled").value(true));
        asRecruiter(post(path + "/cancellation"), null).andExpect(status().isOk());

        assertThat(told("EVENT_CANCELLED")).containsExactlyInAnyOrder(first, second);
        asRecruiter(put(path), body("Forum", "Tunis", "", 2, nextWeek)).andExpect(status().isConflict());
    }

    @Test
    void theCompanyReadsTheRegistrationsInOrder() throws Exception {
        RecruitmentEvent event = event(1, nextWeek);
        registered(event, first, second);
        stubName(first, "Lina", "Ben Ali");

        asRecruiter(get(EVENTS + "/" + event.getId() + "/registrations"), null).andExpect(status().isOk())
                .andExpect(jsonPath("$[0].candidateName").value("Lina Ben Ali")).andExpect(jsonPath("$[0].place").value("REGISTERED"))
                .andExpect(jsonPath("$[1].candidateName").value(nullValue())).andExpect(jsonPath("$[1].place").value("WAITING"));
        asRecruiter(get(EVENTS + "/" + UUID.randomUUID() + "/registrations"), null).andExpect(status().isNotFound());
    }

    @Test
    void aCandidateOfAnAnonymousOfferIsRegisteredWithoutNameNorId() throws Exception {
        RecruitmentEvent event = event(5, nextWeek);
        registered(event, first, second);
        stubName(first, "Lina", "Ben Ali");
        stubName(second, "Sami", "Trabelsi");
        Application application = applications.save(Application.builder().id(UUID.randomUUID()).candidateId(first).companyId(company)
                .jobId(UUID.randomUUID()).status(ApplicationStatus.IN_REVIEW).anonymous(true).appliedAt(Instant.now()).build());

        asRecruiter(get(EVENTS + "/" + event.getId() + "/registrations"), null).andExpect(status().isOk())
                .andExpect(jsonPath("$[0].anonymous").value(true)).andExpect(jsonPath("$[0].place").value("REGISTERED"))
                .andExpect(content().string(not(containsString("Lina")))).andExpect(content().string(not(containsString(first.toString()))))
                .andExpect(jsonPath("$[1].anonymous").value(false)).andExpect(jsonPath("$[1].candidateName").value("Sami Trabelsi"));

        application.setStatus(ApplicationStatus.INTERVIEW);
        applications.save(application);
        asRecruiter(get(EVENTS + "/" + event.getId() + "/registrations"), null)
                .andExpect(jsonPath("$[0].candidateName").value("Lina Ben Ali"));
    }

    @Test
    void erasingACandidateFreesTheirSeat() throws Exception {
        registered(event(1, nextWeek), first, second);

        call(delete("/internal/v1/candidates/" + first + "/data"), new UUID(0, 0), "SERVICE", null).andExpect(status().isNoContent());

        assertThat(registrations.findAll()).extracting(EventRegistration::getCandidateId).containsExactly(second);
        assertThat(told("EVENT_SEAT_FREED")).containsExactly(second);
    }
}
