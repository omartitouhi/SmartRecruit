package com.smartrecruit.job.controller;

import com.smartrecruit.job.model.JobStatus;
import com.smartrecruit.job.repository.JobInvitationRepository;
import com.smartrecruit.job.support.JobApiTest;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.test.web.servlet.ResultActions;

import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.contains;
import static org.hamcrest.Matchers.empty;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** BE-REC-02: candidates recommended for an offer, and invitation to apply. */
class CandidateSourcingIntegrationTest extends JobApiTest {

    private static final String FINDABLE = "/internal/v1/candidates/searchable";
    private static final String PROFILES = FINDABLE + "/profiles";
    private static final String AI = "/api/v1/ai/recommendation/candidates";
    private static final String NOTIFICATIONS = "/internal/v1/notifications";

    private final UUID recruiter = UUID.randomUUID();
    private final UUID company = UUID.randomUUID();
    private final UUID alice = UUID.randomUUID();
    private final UUID bilel = UUID.randomUUID();
    private UUID job;

    @Autowired
    private JobInvitationRepository invitations;

    @BeforeEach
    void setUp() {
        invitations.deleteAll();
        memberOf(recruiter, company, "Acme");
        job = saveJob(company, "Développeur Java", JobStatus.PUBLISHED).getId();
        BACKENDS.respond(FINDABLE, 200, "[\"%s\", \"%s\"]".formatted(alice, bilel));
        BACKENDS.respond(PROFILES, 200, """
                [{"id": "%s", "firstName": "Alice"}, {"id": "%s", "firstName": "Bilel"}]""".formatted(alice, bilel));
        BACKENDS.respond(AI, 200, """
                {"recommendations": [
                  {"candidateId": "%s", "score": 61.5, "matchedSkills": ["Java"], "explanation": "Correct"},
                  {"candidateId": "%s", "score": 88, "matchedSkills": ["Java", "Spring"], "explanation": "Très bon"},
                  {"candidateId": "%s", "score": 99, "matchedSkills": [], "explanation": "Plus dans la CVthèque"}]}
                """.formatted(alice, bilel, UUID.randomUUID()));
        BACKENDS.respond(NOTIFICATIONS, 204, "");
    }

    private ResultActions recommended(UUID jobId) throws Exception {
        return mockMvc.perform(get("/api/v1/jobs/" + jobId + "/recommended-candidates").with(as(recruiter, "RECRUITER")));
    }

    private ResultActions invite(UUID jobId, UUID candidate) throws Exception {
        return mockMvc.perform(put("/api/v1/jobs/" + jobId + "/invitations/" + candidate).with(as(recruiter, "RECRUITER")));
    }

    @Test
    void ranksOnlyFindableCandidatesBestFirst() throws Exception {
        recommended(job).andExpect(status().isOk())
                .andExpect(jsonPath("$[*].candidate.firstName", contains("Bilel", "Alice")))
                .andExpect(jsonPath("$[0].score").value(88)).andExpect(jsonPath("$[0].matchedSkills", contains("Java", "Spring")))
                .andExpect(jsonPath("$[0].explanation").value("Très bon")).andExpect(jsonPath("$[0].invited").value(false));
        assertThat(BACKENDS.callsTo(FINDABLE).getFirst().query()).isEqualTo("companyId=" + company);
        assertThat(BACKENDS.callsTo(AI).getFirst().body()).contains(job.toString(), alice.toString(), bilel.toString());
    }

    @Test
    void nobodyInTheTalentSearchMeansNoCallToTheAi() throws Exception {
        BACKENDS.respond(FINDABLE, 200, "[]");
        recommended(job).andExpect(status().isOk()).andExpect(jsonPath("$", empty()));
        assertThat(BACKENDS.callsTo(AI)).isEmpty();
    }

    @Test
    void answers503WithoutTheAiOrTheAnalysisAndRefusesOtherCompanies() throws Exception {
        for (int failure : new int[]{500, 404}) {
            BACKENDS.respond(AI, failure, "{}");
            recommended(job).andExpect(status().isServiceUnavailable());
        }
        recommended(saveJob(UUID.randomUUID(), "Ailleurs", JobStatus.PUBLISHED).getId()).andExpect(status().isForbidden());
        recommended(UUID.randomUUID()).andExpect(status().isNotFound());
        mockMvc.perform(get("/api/v1/jobs/" + job + "/recommended-candidates").with(as(alice, "CANDIDATE"))).andExpect(status().isForbidden());
    }

    @Test
    void anInvitationNotifiesTheCandidateOnce() throws Exception {
        invite(job, alice).andExpect(status().isNoContent());
        invite(job, alice).andExpect(status().isConflict());
        assertThat(BACKENDS.callsTo(NOTIFICATIONS)).hasSize(1);
        assertThat(BACKENDS.callsTo(NOTIFICATIONS).getFirst().body())
                .contains("JOB_INVITATION", "Acme vous invite à postuler : Développeur Java", "/candidate/jobs/" + job, alice.toString());
        recommended(job).andExpect(jsonPath("$[1].candidate.firstName").value("Alice")).andExpect(jsonPath("$[1].invited").value(true));
    }

    @Test
    void onlyFindableCandidatesAreInvitedToAnOpenOffer() throws Exception {
        invite(saveJob(company, "Brouillon", JobStatus.DRAFT).getId(), alice).andExpect(status().isConflict());
        invite(saveJob(UUID.randomUUID(), "Ailleurs", JobStatus.PUBLISHED).getId(), alice).andExpect(status().isForbidden());
        BACKENDS.respond(PROFILES, 200, "[]");
        invite(job, alice).andExpect(status().isNotFound());
        BACKENDS.respond(PROFILES, 503, "{}");
        invite(job, alice).andExpect(status().isServiceUnavailable());
        assertThat(BACKENDS.callsTo(NOTIFICATIONS)).isEmpty();
    }

    @Test
    void invitationsAreExportedThenErasedWithTheCandidate() throws Exception {
        invite(job, alice).andExpect(status().isNoContent());
        UUID service = new UUID(0, 0);
        mockMvc.perform(get("/internal/v1/candidates/" + alice + "/export").with(as(service, "SERVICE")))
                .andExpect(jsonPath("$.jobInvitations[0].jobId").value(job.toString()));
        mockMvc.perform(delete("/internal/v1/candidates/" + alice + "/saved-jobs").with(as(service, "SERVICE")))
                .andExpect(status().isNoContent());
        assertThat(invitations.count()).isZero();
    }
}
