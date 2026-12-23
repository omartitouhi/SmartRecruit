package com.smartrecruit.job.controller;

import com.jayway.jsonpath.JsonPath;
import com.smartrecruit.job.exception.ApiException;
import com.smartrecruit.job.model.Job;
import com.smartrecruit.job.model.JobStatus;
import com.smartrecruit.job.service.JobService;
import com.smartrecruit.job.support.JobApiTest;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.web.servlet.ResultActions;

import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.hamcrest.Matchers.contains;
import static org.hamcrest.Matchers.empty;
import static org.hamcrest.Matchers.nullValue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** Approval by an owner (BE-JOB-15), scheduled publication (BE-JOB-14) and the free plan on both (BE-SUB-01). */
class JobApprovalIntegrationTest extends JobApiTest {

    private static final String NOTIFICATIONS = "/internal/v1/notifications";
    private static final String TOMORROW = Instant.now().plus(1, ChronoUnit.DAYS).truncatedTo(ChronoUnit.SECONDS).toString();

    @Autowired
    private JobService jobService;

    private final UUID owner = UUID.randomUUID();
    private final UUID member = UUID.randomUUID();
    private final UUID outsider = UUID.randomUUID();
    private final UUID companyId = UUID.randomUUID();
    private final UUID otherCompany = UUID.randomUUID();

    @BeforeEach
    void companyAskingForApprovals() {
        colleague(owner, companyId, "OWNER", "PREMIUM");
        colleague(member, companyId, "MEMBER", "PREMIUM");
        colleague(outsider, otherCompany, "OWNER", "PREMIUM");
        BACKENDS.respond("/internal/v1/companies/" + companyId + "/owners", 200, "[\"" + owner + "\"]");
        BACKENDS.respond(NOTIFICATIONS, 200, "");
    }

    private static void colleague(UUID account, UUID company, String role, String plan) {
        BACKENDS.respond("/internal/v1/companies/by-member/" + account, 200, """
                {"id": "%s", "name": "Acme", "role": "%s", "jobApprovalRequired": true, "plan": "%s"}""".formatted(company, role, plan));
    }

    private ResultActions publish(UUID account, String extra) throws Exception {
        return mockMvc.perform(post("/api/v1/jobs").with(as(account, "RECRUITER")).contentType(MediaType.APPLICATION_JSON).content("""
                {"title": "Développeur Java", "missions": "Concevoir et maintenir nos microservices Spring Boot.",
                 "requiredSkills": ["Java"], "experienceLevel": "SENIOR", "contractType": "CDI", "location": "Tunis"%s}"""
                .formatted(extra)));
    }

    private UUID waitingOffer(String extra) throws Exception {
        String body = publish(member, extra).andExpect(status().isCreated())
                .andExpect(jsonPath("$.status").value("DRAFT"))
                .andExpect(jsonPath("$.pendingApproval").value(true))
                .andReturn().getResponse().getContentAsString();
        return UUID.fromString(JsonPath.read(body, "$.id"));
    }

    private ResultActions decide(UUID account, UUID jobId, String body) throws Exception {
        return mockMvc.perform(post("/api/v1/jobs/" + jobId + "/approval").with(as(account, "RECRUITER"))
                .contentType(MediaType.APPLICATION_JSON).content(body));
    }

    private ResultActions approve(UUID account, UUID jobId) throws Exception {
        return decide(account, jobId, "{\"approved\": true}");
    }

    private ResultActions putOnline(UUID account, UUID jobId) throws Exception {
        return mockMvc.perform(patch("/api/v1/jobs/" + jobId + "/status").with(as(account, "RECRUITER"))
                .contentType(MediaType.APPLICATION_JSON).content("{\"status\": \"PUBLISHED\"}"));
    }

    private ResultActions edit(UUID account, UUID jobId, String body) throws Exception {
        return mockMvc.perform(patch("/api/v1/jobs/" + jobId).with(as(account, "RECRUITER"))
                .contentType(MediaType.APPLICATION_JSON).content(body));
    }

    private ResultActions pending(UUID account) throws Exception {
        return mockMvc.perform(get("/api/v1/jobs/pending-approval").with(as(account, "RECRUITER")));
    }

    private Job draft(Instant publishAt) {
        Job job = saveJob(companyId, "Brouillon", JobStatus.DRAFT);
        job.setPublishAt(publishAt);
        return jobRepository.save(job);
    }

    // --- approval

    @Test
    void theOfferOfAMemberWaitsUntilAnOwnerApprovesIt() throws Exception {
        UUID id = waitingOffer("");

        assertThat(BACKENDS.awaitCallsTo(NOTIFICATIONS, 1).getFirst().body())
                .contains(owner.toString(), "JOB_APPROVAL", "/recruiter/approvals").doesNotContain(member.toString());
        mockMvc.perform(get("/api/v1/jobs/" + id).with(as(UUID.randomUUID(), "CANDIDATE"))).andExpect(status().isNotFound());
        pending(owner).andExpect(status().isOk()).andExpect(jsonPath("$[*].id", contains(id.toString())));

        approve(owner, id).andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("PUBLISHED"))
                .andExpect(jsonPath("$.pendingApproval").value(false))
                .andExpect(jsonPath("$.publishedAt").isNotEmpty());

        assertThat(BACKENDS.awaitCallsTo(NOTIFICATIONS, 2).getLast().body())
                .contains(member.toString(), "est validée", "/recruiter/jobs/" + id + "/edit");
        pending(owner).andExpect(jsonPath("$", empty()));
        approve(owner, id).andExpect(status().isConflict());
    }

    @Test
    void theOfferOfAnOwnerNeedsNoApproval() throws Exception {
        publish(owner, "").andExpect(status().isCreated())
                .andExpect(jsonPath("$.status").value("PUBLISHED"))
                .andExpect(jsonPath("$.pendingApproval").value(false));
    }

    @Test
    void aRefusalNeedsAReasonAndSendsTheOfferBackToItsAuthor() throws Exception {
        UUID id = waitingOffer(", \"publishAt\": \"" + TOMORROW + "\"");

        decide(owner, id, "{\"approved\": false}").andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.fieldErrors.refusalExplained").value("Un refus doit être motivé"));
        decide(owner, id, "{\"approved\": false, \"reason\": \"  \"}").andExpect(status().isBadRequest());
        decide(owner, id, "{\"approved\": false, \"reason\": \"%s\"}".formatted("r".repeat(501))).andExpect(status().isBadRequest());
        decide(owner, id, "{}").andExpect(status().isBadRequest()).andExpect(jsonPath("$.fieldErrors.approved").isNotEmpty());
        assertThat(reload(id).getApprovalRequestedAt()).isNotNull();

        decide(owner, id, "{\"approved\": false, \"reason\": \" Salaire manquant \"}").andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("DRAFT"))
                .andExpect(jsonPath("$.pendingApproval").value(false))
                .andExpect(jsonPath("$.approvalRefusal").value("Salaire manquant"))
                .andExpect(jsonPath("$.publishAt").value(nullValue()));
        assertThat(BACKENDS.awaitCallsTo(NOTIFICATIONS, 2).getLast().body()).contains(member.toString(), "est à revoir");

        // Asking again erases the refusal, and only the first request notifies the owners.
        putOnline(member, id).andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("DRAFT"))
                .andExpect(jsonPath("$.pendingApproval").value(true))
                .andExpect(jsonPath("$.approvalRefusal").value(nullValue()));
        putOnline(member, id).andExpect(status().isOk());
        finishBackgroundTasks();
        assertThat(BACKENDS.callsTo(NOTIFICATIONS)).hasSize(3);
    }

    @Test
    void aMemberNeitherSeesTheRequestsNorDecides() throws Exception {
        UUID id = waitingOffer("");

        pending(member).andExpect(status().isForbidden());
        approve(member, id).andExpect(status().isForbidden());
        decide(member, id, "{\"approved\": false, \"reason\": \"Non\"}").andExpect(status().isForbidden());
        assertThat(reload(id).getStatus()).isEqualTo(JobStatus.DRAFT);
        assertThat(reload(id).getApprovalRequestedAt()).isNotNull();
    }

    @Test
    void theOwnerOfAnotherCompanyNeitherSeesTheRequestsNorDecides() throws Exception {
        UUID id = waitingOffer("");

        pending(outsider).andExpect(status().isOk()).andExpect(jsonPath("$", empty()));
        approve(outsider, id).andExpect(status().isForbidden());
        decide(outsider, id, "{\"approved\": false, \"reason\": \"Non\"}").andExpect(status().isForbidden());
        mockMvc.perform(get("/api/v1/jobs/" + id).with(as(outsider, "RECRUITER"))).andExpect(status().isNotFound());
        assertThat(reload(id).getApprovalRequestedAt()).isNotNull();
        assertThat(reload(id).getApprovalRefusal()).isNull();
    }

    @Test
    void candidatesHaveNoAccessToApprovals() throws Exception {
        UUID id = waitingOffer("");
        UUID candidate = UUID.randomUUID();

        mockMvc.perform(get("/api/v1/jobs/pending-approval").with(as(candidate, "CANDIDATE"))).andExpect(status().isForbidden());
        mockMvc.perform(post("/api/v1/jobs/" + id + "/approval").with(as(candidate, "CANDIDATE"))
                .contentType(MediaType.APPLICATION_JSON).content("{\"approved\": true}")).andExpect(status().isForbidden());
    }

    @Test
    void approvingNeedsAVerifiedEmailButRefusingDoesNot() throws Exception {
        UUID id = waitingOffer("");

        mockMvc.perform(post("/api/v1/jobs/" + id + "/approval").with(as(owner, "RECRUITER", false, true))
                .contentType(MediaType.APPLICATION_JSON).content("{\"approved\": true}")).andExpect(status().isForbidden());
        mockMvc.perform(post("/api/v1/jobs/" + id + "/approval").with(as(owner, "RECRUITER", false, true))
                        .contentType(MediaType.APPLICATION_JSON).content("{\"approved\": false, \"reason\": \"Non\"}"))
                .andExpect(status().isOk());
    }

    @Test
    void anOfferPastItsDeadlineCannotBeApprovedAndKeepsWaiting() throws Exception {
        UUID id = waitingOffer("");
        Job job = jobRepository.findById(id).orElseThrow();
        job.setApplicationDeadline(LocalDate.now(ZoneOffset.UTC).minusDays(1));
        jobRepository.save(job);

        approve(owner, id).andExpect(status().isConflict());

        assertThat(reload(id).getStatus()).isEqualTo(JobStatus.DRAFT);
        assertThat(reload(id).getApprovalRequestedAt()).isNotNull();
    }

    @Test
    void theOwnersAreNotifiedOnABestEffortBasis() throws Exception {
        BACKENDS.respond("/internal/v1/companies/" + companyId + "/owners", 503, "");
        waitingOffer("");
        finishBackgroundTasks();
        assertThat(BACKENDS.callsTo(NOTIFICATIONS)).isEmpty();

        BACKENDS.respond("/internal/v1/companies/" + companyId + "/owners", 200, "[\"" + owner + "\"]");
        BACKENDS.respond(NOTIFICATIONS, 503, "");
        waitingOffer("");
        assertThat(BACKENDS.awaitCallsTo(NOTIFICATIONS, 1)).hasSize(1);
    }

    @Test
    void approvingBeyondTheFreePlanGets402AndTheOfferKeepsWaiting() throws Exception {
        colleague(owner, companyId, "OWNER", "FREE");
        for (int i = 0; i < 3; i++) {
            saveJob(companyId, "En ligne " + i, JobStatus.PUBLISHED);
        }
        UUID id = waitingOffer("");

        approve(owner, id).andExpect(status().isPaymentRequired());

        assertThat(reload(id).getStatus()).isEqualTo(JobStatus.DRAFT);
        assertThat(reload(id).getApprovalRequestedAt()).isNotNull();
    }

    // --- scheduled publication

    @Test
    void anApprovedScheduledOfferWaitsForItsDate() throws Exception {
        UUID id = waitingOffer(", \"publishAt\": \"" + TOMORROW + "\"");

        approve(owner, id).andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("DRAFT"))
                .andExpect(jsonPath("$.publishAt").value(TOMORROW))
                .andExpect(jsonPath("$.pendingApproval").value(false));
        assertThat(jobService.publishDue()).isZero();

        Job job = jobRepository.findById(id).orElseThrow();
        job.setPublishAt(Instant.now().minusSeconds(1));
        jobRepository.save(job);
        premium(companyId);
        assertThat(jobService.publishDue()).isEqualTo(1);
        assertThat(reload(id).getStatus()).isEqualTo(JobStatus.PUBLISHED);
        assertThat(reload(id).getPublishAt()).isNull();
        assertThat(jobService.publishDue()).isZero();
    }

    @Test
    void aMemberChangingAnApprovedScheduledOfferNeedsANewApproval() throws Exception {
        UUID id = waitingOffer(", \"publishAt\": \"" + TOMORROW + "\"");
        approve(owner, id).andExpect(status().isOk());

        edit(member, id, "{\"title\": \"Développeur Java\"}").andExpect(jsonPath("$.pendingApproval").value(false));
        edit(owner, id, "{\"title\": \"Développeur Java confirmé\"}").andExpect(jsonPath("$.pendingApproval").value(false));
        edit(member, id, "{\"title\": \"Tout autre chose\"}").andExpect(status().isOk())
                .andExpect(jsonPath("$.pendingApproval").value(true));

        assertThat(BACKENDS.awaitCallsTo(NOTIFICATIONS, 3).getLast().body()).contains(owner.toString(), "Tout autre chose");
    }

    @Test
    void aMemberChangingTheCoverOrTheTestOfAnApprovedScheduledOfferNeedsANewApproval() throws Exception {
        UUID id = waitingOffer(", \"publishAt\": \"" + TOMORROW + "\"");
        approve(owner, id).andExpect(status().isOk());

        // Nothing to remove, or the change of an owner: still approved.
        mockMvc.perform(delete("/api/v1/jobs/" + id + "/cover").with(as(member, "RECRUITER"))).andExpect(status().isNoContent());
        mockMvc.perform(delete("/api/v1/jobs/" + id + "/test").with(as(member, "RECRUITER"))).andExpect(status().isNoContent());
        cover(owner, id).andExpect(jsonPath("$.pendingApproval").value(false));
        test(owner, id, 20);
        test(member, id, 20);
        assertThat(reload(id).getApprovalRequestedAt()).isNull();

        cover(member, id).andExpect(jsonPath("$.pendingApproval").value(true));
        assertThat(BACKENDS.awaitCallsTo(NOTIFICATIONS, 3).getLast().body()).contains(owner.toString(), "JOB_APPROVAL");
        approve(owner, id).andExpect(status().isOk());
        mockMvc.perform(delete("/api/v1/jobs/" + id + "/cover").with(as(member, "RECRUITER"))).andExpect(status().isNoContent());
        assertThat(reload(id).getApprovalRequestedAt()).isNotNull();
        approve(owner, id).andExpect(status().isOk());
        test(member, id, 30);
        assertThat(reload(id).getApprovalRequestedAt()).isNotNull();
        approve(owner, id).andExpect(status().isOk());
        mockMvc.perform(delete("/api/v1/jobs/" + id + "/test").with(as(member, "RECRUITER"))).andExpect(status().isNoContent());
        assertThat(reload(id).getApprovalRequestedAt()).isNotNull();
    }

    private ResultActions cover(UUID account, UUID jobId) throws Exception {
        byte[] png = {(byte) 0x89, 'P', 'N', 'G', '\r', '\n', 0x1A, '\n'};
        return mockMvc.perform(multipart(HttpMethod.PUT, "/api/v1/jobs/" + jobId + "/cover")
                .file(new MockMultipartFile("file", "c.png", "image/png", png)).with(as(account, "RECRUITER"))).andExpect(status().isOk());
    }

    private void test(UUID account, UUID jobId, int minutes) throws Exception {
        mockMvc.perform(put("/api/v1/jobs/" + jobId + "/test").with(as(account, "RECRUITER")).contentType(MediaType.APPLICATION_JSON).content("""
                {"durationMinutes": %d, "passScore": 60, "questions": [{"text": "Q", "options": ["a", "b"], "correct": 1}]}"""
                .formatted(minutes))).andExpect(status().isOk());
    }

    @Test
    void aMemberCannotScheduleADraftWithoutApproval() throws Exception {
        Job job = draft(null);

        edit(member, job.getId(), "{\"publishAt\": \"" + TOMORROW + "\"}").andExpect(status().isOk())
                .andExpect(jsonPath("$.pendingApproval").value(true));
    }

    @Test
    void theDateOfAPublicationIsChecked() throws Exception {
        UUID draft = draft(null).getId();
        UUID online = saveJob(companyId, "En ligne", JobStatus.PUBLISHED).getId();
        String yesterday = Instant.now().minus(1, ChronoUnit.DAYS).toString();

        edit(owner, draft, "{\"publishAt\": \"" + yesterday + "\"}").andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.fieldErrors.publishAt").value("La date de publication doit être dans le futur"));
        edit(owner, online, "{\"publishAt\": \"" + TOMORROW + "\"}").andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.fieldErrors.publishAt").value("Seul un brouillon peut être programmé"));
        String today = LocalDate.now(ZoneOffset.UTC).toString();
        edit(owner, draft, "{\"publishAt\": \"%s\", \"applicationDeadline\": \"%s\"}".formatted(TOMORROW, today))
                .andExpect(status().isBadRequest()).andExpect(jsonPath("$.fieldErrors.applicationDeadline").isNotEmpty());
        publish(owner, ", \"publishAt\": \"%s\", \"applicationDeadline\": \"%s\"".formatted(TOMORROW, today))
                .andExpect(status().isBadRequest()).andExpect(jsonPath("$.fieldErrors.applicationDeadline").isNotEmpty());
        mockMvc.perform(patch("/api/v1/jobs/" + draft).with(as(owner, "RECRUITER", false, true))
                        .contentType(MediaType.APPLICATION_JSON).content("{\"publishAt\": \"" + TOMORROW + "\"}"))
                .andExpect(status().isForbidden());

        edit(owner, draft, "{\"publishAt\": \"" + TOMORROW + "\"}").andExpect(status().isOk())
                .andExpect(jsonPath("$.publishAt").value(TOMORROW));
        edit(owner, draft, "{\"publishAt\": null}").andExpect(status().isOk()).andExpect(jsonPath("$.publishAt").value(nullValue()));
    }

    @Test
    void anOfferScheduledInThePastIsPublishedAtOnce() throws Exception {
        publish(owner, ", \"publishAt\": \"2026-01-01T08:00:00Z\"").andExpect(status().isCreated())
                .andExpect(jsonPath("$.status").value("PUBLISHED"))
                .andExpect(jsonPath("$.publishAt").value(nullValue()));
    }

    @Test
    void dueOffersStillWaitingForAnOwnerAreNotPublished() {
        Job job = draft(Instant.now().minusSeconds(60));
        job.setApprovalRequestedAt(Instant.now());
        jobRepository.save(job);

        assertThat(jobService.publishDue()).isZero();
        assertThat(reload(job.getId()).getPublishAt()).isNotNull();
    }

    @Test
    void dueOffersPastTheirDeadlineLoseTheirDateAndStayDrafts() {
        Job job = draft(Instant.now().minusSeconds(60));
        job.setApplicationDeadline(LocalDate.now(ZoneOffset.UTC).minusDays(1));
        jobRepository.save(job);
        premium(companyId);

        assertThat(jobService.publishDue()).isZero();
        assertThat(reload(job.getId()).getStatus()).isEqualTo(JobStatus.DRAFT);
        assertThat(reload(job.getId()).getPublishAt()).isNull();
    }

    @Test
    void duePublicationsStopAtTheLimitOfTheFreePlan() {
        directoryKnows(companyId, "Acme");
        saveJob(companyId, "En ligne 1", JobStatus.PUBLISHED);
        saveJob(companyId, "En ligne 2", JobStatus.PUBLISHED);
        draft(Instant.now().minusSeconds(60));
        draft(Instant.now().minusSeconds(60));

        assertThat(jobService.publishDue()).isEqualTo(1);
        assertThat(jobRepository.countByCompanyIdAndStatus(companyId, JobStatus.PUBLISHED)).isEqualTo(3);
        assertThat(jobRepository.findAll()).allSatisfy(job -> assertThat(job.getPublishAt()).isNull());
    }

    @Test
    void withoutUserServiceDueOffersKeepTheirDateForTheNextRun() {
        Job job = draft(Instant.now().minus(Duration.ofMinutes(1)));
        BACKENDS.respond("/internal/v1/companies", 503, "");

        assertThatThrownBy(jobService::publishDue).isInstanceOf(ApiException.class);
        assertThat(reload(job.getId()).getPublishAt()).isNotNull();
    }

    // --- plan

    @Test
    void theQuotaCountsOnlyTheOnlineOffersOfTheCompany() throws Exception {
        saveJob(companyId, "En ligne", JobStatus.PUBLISHED);
        saveJob(companyId, "Clôturée", JobStatus.CLOSED);
        saveJob(otherCompany, "Ailleurs", JobStatus.PUBLISHED);

        mockMvc.perform(get("/api/v1/jobs/quota").with(as(owner, "RECRUITER"))).andExpect(status().isOk())
                .andExpect(jsonPath("$.plan").value("PREMIUM"))
                .andExpect(jsonPath("$.activeOffers").value(1))
                .andExpect(jsonPath("$.limit").value(nullValue()));
        colleague(owner, companyId, "OWNER", "FREE");
        mockMvc.perform(get("/api/v1/jobs/quota").with(as(owner, "RECRUITER")))
                .andExpect(jsonPath("$.plan").value("FREE")).andExpect(jsonPath("$.limit").value(3));
        mockMvc.perform(get("/api/v1/jobs/quota").with(as(owner, "CANDIDATE"))).andExpect(status().isForbidden());
    }

    @Test
    void reopeningAnOfferAlsoCountsInTheFreePlan() throws Exception {
        colleague(owner, companyId, "OWNER", "FREE");
        for (int i = 0; i < 3; i++) {
            saveJob(companyId, "En ligne " + i, JobStatus.PUBLISHED);
        }
        UUID closed = saveJob(companyId, "Clôturée", JobStatus.CLOSED).getId();

        putOnline(owner, closed).andExpect(status().isPaymentRequired());
        assertThat(reload(closed).getStatus()).isEqualTo(JobStatus.CLOSED);
    }

    private static void premium(UUID company) {
        BACKENDS.respond("/internal/v1/companies", 200, "[{\"id\": \"%s\", \"name\": \"Acme\", \"plan\": \"PREMIUM\"}]".formatted(company));
    }
}
