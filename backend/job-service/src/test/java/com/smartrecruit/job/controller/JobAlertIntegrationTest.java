package com.smartrecruit.job.controller;

import com.jayway.jsonpath.JsonPath;
import com.smartrecruit.job.model.Job;
import com.smartrecruit.job.model.JobAlert;
import com.smartrecruit.job.model.JobStatus;
import com.smartrecruit.job.repository.JobAlertRepository;
import com.smartrecruit.job.support.JobApiTest;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.ResultActions;

import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.contains;
import static org.hamcrest.Matchers.empty;
import static org.hamcrest.Matchers.nullValue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** Job alerts (BE-JOB-07): saved searches of a candidate, notified of the matching offers once published. */
class JobAlertIntegrationTest extends JobApiTest {

    private static final String NOTIFICATIONS = "/internal/v1/notifications";

    @Autowired
    private JobAlertRepository alerts;

    private final UUID candidate = UUID.randomUUID();
    private final UUID other = UUID.randomUUID();
    private final UUID recruiter = UUID.randomUUID();
    private final UUID companyId = UUID.randomUUID();

    @BeforeEach
    void premiumCompany() {
        alerts.deleteAll();
        memberOfPremium(recruiter, companyId, "Acme");
        BACKENDS.respond(NOTIFICATIONS, 200, "");
    }

    /** An alert left behind would notify the offers of the other test classes. */
    @AfterEach
    void removeAlerts() {
        finishBackgroundTasks();
        alerts.deleteAll();
    }

    private ResultActions create(UUID account, String body) throws Exception {
        return mockMvc.perform(post("/api/v1/jobs/alerts").with(as(account, "CANDIDATE"))
                .contentType(MediaType.APPLICATION_JSON).content(body));
    }

    private ResultActions list(UUID account) throws Exception {
        return mockMvc.perform(get("/api/v1/jobs/alerts").with(as(account, "CANDIDATE"))).andExpect(status().isOk());
    }

    private UUID publish(String title) throws Exception {
        String body = mockMvc.perform(post("/api/v1/jobs").with(as(recruiter, "RECRUITER")).contentType(MediaType.APPLICATION_JSON).content("""
                {"title": "%s", "missions": "Concevoir et maintenir nos microservices Spring Boot.", "requiredSkills": ["Java"],
                 "experienceLevel": "SENIOR", "contractType": "CDI", "location": "Tunis, Lac 2"}""".formatted(title)))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString();
        return UUID.fromString(JsonPath.read(body, "$.id"));
    }

    @Test
    void anAlertIsCleanedStoredAndListedForItsCandidateOnly() throws Exception {
        create(candidate, """
                {"name": " Java à Tunis ", "keyword": " ", "location": "Tunis", "skills": ["Java", " java "], "contractType": "CDI"}""")
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.name").value("Java à Tunis"))
                .andExpect(jsonPath("$.keyword").value(nullValue()))
                .andExpect(jsonPath("$.skills", contains("Java")));

        list(candidate).andExpect(jsonPath("$.length()").value(1)).andExpect(jsonPath("$[0].contractType").value("CDI"));
        list(other).andExpect(jsonPath("$", empty()));
    }

    @Test
    void anAlertWithoutCriterionOrOutOfLimitsGets400() throws Exception {
        create(candidate, "{\"name\": \"Tout\", \"skills\": []}").andExpect(status().isBadRequest());
        create(candidate, "{\"keyword\": \"%s\"}".formatted("k".repeat(101))).andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.fieldErrors.keyword").isNotEmpty());
        create(candidate, "{\"skills\": [\"Java\", null]}").andExpect(status().isBadRequest());
        create(candidate, "{\"contractType\": \"BENEVOLAT\"}").andExpect(status().isBadRequest());
        assertThat(alerts.count()).isZero();
    }

    @Test
    void eachCriterionIsEnoughForAnAlertAndTheSixthIsRefused() throws Exception {
        for (String body : List.of("{\"keyword\": \"java\"}", "{\"location\": \"Tunis\"}", "{\"skills\": [\"Java\"]}",
                "{\"contractType\": \"CDI\"}", "{\"experienceLevel\": \"SENIOR\"}")) {
            create(candidate, body).andExpect(status().isCreated());
        }
        create(candidate, "{\"keyword\": \"spring\"}").andExpect(status().isConflict());
        create(other, "{\"keyword\": \"spring\"}").andExpect(status().isCreated());
    }

    @Test
    void onlyTheCandidateDeletesTheirAlert() throws Exception {
        create(candidate, "{\"keyword\": \"java\"}").andExpect(status().isCreated());
        UUID id = alerts.findAll().getFirst().getId();

        mockMvc.perform(delete("/api/v1/jobs/alerts/" + id).with(as(other, "CANDIDATE"))).andExpect(status().isNotFound());
        assertThat(alerts.existsById(id)).isTrue();
        mockMvc.perform(delete("/api/v1/jobs/alerts/" + id).with(as(candidate, "CANDIDATE"))).andExpect(status().isNoContent());
        assertThat(alerts.existsById(id)).isFalse();
        mockMvc.perform(get("/api/v1/jobs/alerts").with(as(recruiter, "RECRUITER"))).andExpect(status().isForbidden());
    }

    @Test
    void aMatchingPublicationNotifiesEachCandidateOnce() throws Exception {
        create(candidate, "{\"keyword\": \"java\"}").andExpect(status().isCreated());
        create(candidate, "{\"location\": \"tunis\"}").andExpect(status().isCreated());
        create(other, "{\"keyword\": \"comptable\"}").andExpect(status().isCreated());

        UUID id = publish("Développeur Java " + "x".repeat(200));

        String body = BACKENDS.awaitCallsTo(NOTIFICATIONS, 1).getFirst().body();
        assertThat(body).contains("JOB_ALERT", "/candidate/jobs/" + id, "x…").doesNotContain(other.toString(), "x".repeat(150));
        assertThat(body.split(candidate.toString(), -1)).hasSize(2);
    }

    @Test
    void draftsAndReopenedOffersNotifyNobody() throws Exception {
        create(candidate, "{\"contractType\": \"CDI\"}").andExpect(status().isCreated());
        Job closed = saveJob(companyId, "Clôturée", JobStatus.CLOSED);

        mockMvc.perform(post("/api/v1/jobs/" + closed.getId() + "/duplicate").with(as(recruiter, "RECRUITER"))).andExpect(status().isCreated());
        mockMvc.perform(patch("/api/v1/jobs/" + closed.getId() + "/status").with(as(recruiter, "RECRUITER"))
                .contentType(MediaType.APPLICATION_JSON).content("{\"status\": \"PUBLISHED\"}")).andExpect(status().isOk());

        finishBackgroundTasks();
        assertThat(BACKENDS.callsTo(NOTIFICATIONS)).isEmpty();
    }

    @Test
    void everyCriterionOfAnAlertMustMatch() {
        Job job = saveJob(companyId, "Développeur Java", JobStatus.PUBLISHED);

        assertThat(alert("java", "TUNIS", List.of("cobol", "SPRING"), "CDI", "SENIOR").matches(job)).isTrue();
        assertThat(alert("description suffisamment", null, List.of(), null, null).matches(job)).isTrue();
        assertThat(alert("python", null, List.of(), null, null).matches(job)).isFalse();
        assertThat(alert("java", "Sfax", List.of(), null, null).matches(job)).isFalse();
        assertThat(alert("java", null, List.of("Cobol"), null, null).matches(job)).isFalse();
        assertThat(alert("java", null, List.of(), "CDD", null).matches(job)).isFalse();
        assertThat(alert("java", null, List.of(), "CDI", "JUNIOR").matches(job)).isFalse();

        job.setLocation(null);
        job.setContractType(null);
        job.setExperienceLevel(null);
        assertThat(alert(null, "Tunis", List.of(), null, null).matches(job)).isFalse();
        assertThat(alert(null, null, List.of(), "CDI", null).matches(job)).isFalse();
        assertThat(alert(null, null, List.of(), null, "SENIOR").matches(job)).isFalse();
    }

    private static JobAlert alert(String keyword, String location, List<String> skills, String contract, String experience) {
        return JobAlert.builder().keyword(keyword).location(location).skills(skills).contractType(contract)
                .experienceLevel(experience).build();
    }
}
