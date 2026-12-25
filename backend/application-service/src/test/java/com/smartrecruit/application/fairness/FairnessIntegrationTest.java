package com.smartrecruit.application.fairness;

import com.jayway.jsonpath.JsonPath;
import com.smartrecruit.application.dto.MatchScoreDto;
import com.smartrecruit.application.model.Application;
import com.smartrecruit.application.model.ApplicationStatus;
import com.smartrecruit.application.model.StatusHistoryEntry;
import com.smartrecruit.application.support.ApiTestSupport;
import com.smartrecruit.application.support.FakeServices;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.test.web.servlet.ResultActions;

import java.time.Instant;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.UUID;
import java.util.stream.Collectors;

import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.not;
import static org.hamcrest.Matchers.nullValue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** BE-FAIR-02 and BE-FAIR-03 — fairness report, human reviews. */
class FairnessIntegrationTest extends ApiTestSupport {

    private static final String AUDIT = "POST /internal/v1/audit-events";
    private static final String GROUPS = "POST /internal/v1/candidates/groups";
    private static final String BASE = "/api/v1/applications";
    private static final Instant APPLIED = Instant.parse("2026-12-10T09:00:00Z");

    @Autowired
    private HumanReviewRepository reviews;

    private final UUID companyId = UUID.randomUUID();
    private final UUID jobId = UUID.randomUUID();
    private final UUID recruiterId = UUID.randomUUID();
    private final UUID colleagueId = UUID.randomUUID();
    private final UUID candidateId = UUID.randomUUID();

    @BeforeEach
    void setUp() {
        reviews.deleteAll();
        FakeServices.on(AUDIT, 201, "");
        FakeServices.on(GROUPS, 200, "{}");
        stubCompanyOf(recruiterId, companyId);
        stubMembers(companyId, recruiterId, colleagueId);
        stubAccount(candidateId, "candidate@example.com", "ACTIVE");
        stubJob(jobId, companyId, "PUBLISHED", APPLIED);
    }

    private Application application(UUID candidate, UUID company, UUID job, Double score, ApplicationStatus... steps) {
        List<StatusHistoryEntry> history = new ArrayList<>();
        for (int i = 0; i < steps.length; i++) {
            history.add(new StatusHistoryEntry(steps[i], APPLIED.plusSeconds(i), colleagueId));
        }
        return applications.save(Application.builder().id(UUID.randomUUID()).candidateId(candidate).companyId(company).jobId(job)
                .status(steps[steps.length - 1]).appliedAt(APPLIED).statusHistory(history)
                .matchScore(score == null ? null : new MatchScoreDto(score, List.of())).build());
    }

    private Application mine(Double score, ApplicationStatus... steps) {
        return application(candidateId, companyId, jobId, score, steps);
    }

    private ResultActions ask(UUID application, String json) throws Exception {
        return call(post(BASE + "/" + application + "/human-review"), candidateId, "CANDIDATE", json);
    }

    private String asked(UUID application) throws Exception {
        return JsonPath.read(ask(application, "{\"reason\":\" Mon expérience a été oubliée \"}").andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString(), "$.id");
    }

    private ResultActions answer(String review, String outcome, String message) throws Exception {
        return call(patch(BASE + "/human-reviews/" + review), recruiterId, "RECRUITER",
                "{\"outcome\":\"%s\",\"message\":\"%s\"}".formatted(outcome, message));
    }

    private ResultActions report(UUID user, String role, String query) throws Exception {
        return call(get(BASE + "/fairness" + query), user, role, null);
    }

    @Test
    void theReportComparesTheGroupsOfTheCompany() throws Exception {
        List<String> found = new ArrayList<>();
        for (int i = 0; i < 12; i++) {
            UUID candidate = UUID.randomUUID();
            boolean tunis = i < 6;
            // A candidate interviewed then refused did reach an interview.
            application(candidate, companyId, jobId, tunis ? 80d : 50d, tunis
                    ? new ApplicationStatus[]{ApplicationStatus.RECEIVED, ApplicationStatus.INTERVIEW, ApplicationStatus.REJECTED}
                    : new ApplicationStatus[]{ApplicationStatus.RECEIVED});
            found.add("\"%s\":{\"education\":\"BAC_5\",\"location\":\"%s\",\"experience\":null}".formatted(candidate, tunis ? "Tunis" : "Sfax"));
        }
        application(UUID.randomUUID(), companyId, jobId, 10d, ApplicationStatus.RECEIVED, ApplicationStatus.WITHDRAWN);
        application(UUID.randomUUID(), companyId, UUID.randomUUID(), null, ApplicationStatus.RECEIVED);
        application(UUID.randomUUID(), UUID.randomUUID(), UUID.randomUUID(), 10d, ApplicationStatus.RECEIVED);
        FakeServices.on(GROUPS, 200, found.stream().collect(Collectors.joining(",", "{", "}")));

        report(recruiterId, "RECRUITER", "").andExpect(status().isOk())
                .andExpect(jsonPath("$.applications").value(13)).andExpect(jsonPath("$.scored").value(12))
                .andExpect(jsonPath("$.averageScore").value(65.0))
                .andExpect(jsonPath("$.dimensions[1].groups.length()").value(2))
                .andExpect(jsonPath("$.dimensions[1].groups[1].key").value("Tunis"))
                .andExpect(jsonPath("$.dimensions[1].groups[1].interviewRate").value(100.0))
                .andExpect(jsonPath("$.dimensions[1].gaps.length()").value(2))
                .andExpect(jsonPath("$.dimensions[1].gaps[0].level").value("WATCH"))
                .andExpect(jsonPath("$.dimensions[2].unknownApplications").value(13))
                .andExpect(jsonPath("$.engines[0].engine").value(nullValue()))
                .andExpect(jsonPath("$.humanReviews.averageAnswerDays").value(nullValue()));
        report(recruiterId, "RECRUITER", "?jobId=" + jobId).andExpect(jsonPath("$.applications").value(12));
        report(recruiterId, "RECRUITER", "?from=2026-12-10&to=2026-12-10").andExpect(jsonPath("$.applications").value(13));
        report(recruiterId, "RECRUITER", "?from=2026-12-11").andExpect(jsonPath("$.applications").value(0))
                .andExpect(jsonPath("$.averageScore").value(nullValue()));
        report(UUID.randomUUID(), "ADMIN", "").andExpect(jsonPath("$.applications").value(14));
    }

    @Test
    void theReportIsForTheTeamAndTheAdmins() throws Exception {
        report(candidateId, "CANDIDATE", "").andExpect(status().isForbidden());
        UUID alone = UUID.randomUUID();
        FakeServices.on("GET /internal/v1/companies/by-member/" + alone, 404, "{}");
        report(alone, "RECRUITER", "").andExpect(status().isForbidden());
        call(get(BASE + "/human-reviews"), alone, "RECRUITER", null).andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(0));
        mine(50d, ApplicationStatus.RECEIVED);
        FakeServices.on(GROUPS, 500, "{}");
        report(recruiterId, "RECRUITER", "").andExpect(status().isServiceUnavailable());
    }

    @Test
    void aReviewGoesFromTheCandidateToTheTeamAndBack() throws Exception {
        Application application = mine(42d, ApplicationStatus.RECEIVED);
        String id = asked(application.getId());
        ask(application.getId(), "{}").andExpect(status().isConflict());
        await().untilAsserted(() -> assertThat(notifications.findAll()).filteredOn(n -> n.getType().equals("HUMAN_REVIEW_REQUESTED"))
                .extracting("userId").containsExactlyInAnyOrder(recruiterId, colleagueId));

        call(get(BASE + "/human-reviews?jobId=" + jobId), recruiterId, "RECRUITER", null).andExpect(jsonPath("$.length()").value(1))
                .andExpect(jsonPath("$[0].reason").value("Mon expérience a été oubliée"))
                .andExpect(jsonPath("$[0].score").value(42.0)).andExpect(jsonPath("$[0].answeredAt").value(nullValue()));
        call(get(BASE + "/human-reviews?jobId=" + UUID.randomUUID()), recruiterId, "RECRUITER", null)
                .andExpect(jsonPath("$.length()").value(0));

        answer(id, "REOPENED", "Non").andExpect(status().isConflict());
        answer(id, "CONFIRMED", " ").andExpect(status().isBadRequest());
        answer(id, "SCORE_SET_ASIDE", "Le score ignore votre dernier poste").andExpect(status().isOk())
                .andExpect(jsonPath("$.answeredBy").value(recruiterId.toString()));
        answer(id, "CONFIRMED", "Encore").andExpect(status().isConflict());
        ask(application.getId(), "{}").andExpect(status().isConflict()); // reviewed once

        call(get(BASE + "/human-reviews/me"), candidateId, "CANDIDATE", null)
                .andExpect(jsonPath("$[0].outcome").value("SCORE_SET_ASIDE"))
                .andExpect(jsonPath("$[0].message").value("Le score ignore votre dernier poste"))
                .andExpect(content().string(not(containsString(recruiterId.toString()))));
        assertThat(applications.findById(application.getId()).orElseThrow().getStatus()).isEqualTo(ApplicationStatus.RECEIVED);
        assertThat(notifications.findAll()).filteredOn(n -> n.getUserId().equals(candidateId)).extracting("type")
                .containsExactly("HUMAN_REVIEW_ANSWERED");
        await().untilAsserted(() -> assertThat(FakeServices.calls(AUDIT)).extracting(FakeServices.Call::body)
                .anyMatch(body -> body.contains("HUMAN_REVIEW_REQUESTED")).anyMatch(body -> body.contains("HUMAN_REVIEW_ANSWERED")));
        report(recruiterId, "RECRUITER", "").andExpect(jsonPath("$.humanReviews.answered").value(1))
                .andExpect(jsonPath("$.humanReviews.changed").value(1)).andExpect(jsonPath("$.humanReviews.pending").value(0));
    }

    @Test
    void aRefusalCanBeReopenedAndRefusedAgain() throws Exception {
        Application application = mine(null, ApplicationStatus.RECEIVED, ApplicationStatus.REJECTED);
        application.setAnonymous(true);
        applications.save(application);
        String id = asked(application.getId());
        call(get(BASE + "/human-reviews"), recruiterId, "RECRUITER", null)
                .andExpect(jsonPath("$[0].decidedBy").value(colleagueId.toString()));
        answer(id, "SCORE_SET_ASIDE", "Pas de score").andExpect(status().isConflict());
        answer(id, "REOPENED", "Nous reprenons votre dossier").andExpect(status().isOk())
                .andExpect(jsonPath("$.applicationStatus").value("IN_REVIEW"))
                .andExpect(jsonPath("$.anonymous").value(true)); // refused before any interview: still nobody's name

        Application reopened = applications.findById(application.getId()).orElseThrow();
        assertThat(reopened.getStatus()).isEqualTo(ApplicationStatus.IN_REVIEW);
        assertThat(reopened.getStatusHistory()).hasSize(3).last().satisfies(entry -> {
            assertThat(entry.getMessage()).isEqualTo("Nous reprenons votre dossier");
            assertThat(entry.getChangedBy()).isEqualTo(recruiterId);
        });
        ask(application.getId(), "{}").andExpect(status().isConflict());

        reopened.setStatus(ApplicationStatus.REJECTED);
        reopened.getStatusHistory().add(new StatusHistoryEntry(ApplicationStatus.REJECTED, Instant.now().plusSeconds(5), recruiterId));
        applications.save(reopened);
        ask(application.getId(), "{}").andExpect(status().isCreated()).andExpect(jsonPath("$.reason").value(nullValue()));
    }

    @Test
    void reopeningAfterAnInterviewKeepsTheIdentityKnown() throws Exception {
        Application application = mine(null, ApplicationStatus.RECEIVED, ApplicationStatus.INTERVIEW, ApplicationStatus.REJECTED);
        application.setAnonymous(true);
        applications.save(application);
        answer(asked(application.getId()), "REOPENED", "Nous reprenons votre dossier").andExpect(status().isOk())
                .andExpect(jsonPath("$.anonymous").value(false));
        assertThat(applications.findById(application.getId()).orElseThrow().identityHidden()).isFalse();
    }

    @Test
    void onlyAScoreOrARefusalCanBeReviewed() throws Exception {
        for (UUID nothing : Arrays.asList(mine(null, ApplicationStatus.RECEIVED).getId(), mine(80d, ApplicationStatus.ACCEPTED).getId(),
                mine(80d, ApplicationStatus.WITHDRAWN).getId())) {
            ask(nothing, "{}").andExpect(status().isConflict());
        }
        UUID other = application(UUID.randomUUID(), companyId, jobId, 50d, ApplicationStatus.RECEIVED).getId();
        ask(other, "{}").andExpect(status().isForbidden());
        ask(UUID.randomUUID(), "{}").andExpect(status().isNotFound());
        ask(mine(50d, ApplicationStatus.RECEIVED).getId(), "{\"reason\":\"" + "x".repeat(1001) + "\"}").andExpect(status().isBadRequest());
        assertThat(reviews.count()).isZero();
    }

    @Test
    void anotherCompanyCannotAnswerNorAnyoneOnceWithdrawn() throws Exception {
        String foreign = asked(application(candidateId, UUID.randomUUID(), jobId, 50d, ApplicationStatus.RECEIVED).getId());
        answer(foreign, "CONFIRMED", "Vu").andExpect(status().isForbidden());
        answer(UUID.randomUUID().toString(), "CONFIRMED", "Vu").andExpect(status().isNotFound());

        Application withdrawn = mine(50d, ApplicationStatus.RECEIVED);
        String id = asked(withdrawn.getId());
        withdrawn.setStatus(ApplicationStatus.WITHDRAWN);
        applications.save(withdrawn);
        answer(id, "CONFIRMED", "Vu").andExpect(status().isConflict());
        call(get(BASE + "/human-reviews"), recruiterId, "RECRUITER", null).andExpect(jsonPath("$.length()").value(0));
    }

    @Test
    void theRequestIsKeptWhenTheTeamCannotBeNotified() throws Exception {
        FakeServices.on("GET /internal/v1/companies/" + companyId + "/members", 500, "{}");
        asked(mine(50d, ApplicationStatus.RECEIVED).getId());
        assertThat(reviews.count()).isEqualTo(1);
    }

    @Test
    void reviewsFollowTheCandidatesPersonalData() throws Exception {
        asked(mine(50d, ApplicationStatus.RECEIVED).getId());
        call(get("/internal/v1/candidates/" + candidateId + "/export"), UUID.randomUUID(), "SERVICE", null)
                .andExpect(jsonPath("$.humanReviews[0].reason").value("Mon expérience a été oubliée"));
        call(delete("/internal/v1/candidates/" + candidateId + "/data"), UUID.randomUUID(), "SERVICE", null)
                .andExpect(status().is2xxSuccessful());
        assertThat(reviews.count()).isZero();
    }
}
