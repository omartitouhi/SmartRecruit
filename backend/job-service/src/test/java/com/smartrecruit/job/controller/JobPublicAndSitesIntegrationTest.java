package com.smartrecruit.job.controller;

import com.smartrecruit.job.model.Job;
import com.smartrecruit.job.model.JobStatus;
import com.smartrecruit.job.support.JobApiTest;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.ResultActions;

import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.nullValue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** BE-JOB-08 — a published offer read by a visitor; BE-COMP-13 — an offer located at a site of its company. */
class JobPublicAndSitesIntegrationTest extends JobApiTest {

    private final UUID recruiterId = UUID.randomUUID();
    private final UUID companyId = UUID.randomUUID();
    private final UUID siteId = UUID.randomUUID();

    @BeforeEach
    void companyWithASite() {
        memberOf(recruiterId, companyId, "Acme");
        directoryKnows(companyId, "Acme");
        BACKENDS.respond("/internal/v1/companies/" + companyId + "/sites/" + siteId, 200,
                "{\"id\": \"%s\", \"name\": \"Siège\", \"address\": \"12 rue du Lac\", \"city\": \"Tunis\"}".formatted(siteId));
    }

    @Test
    void visitorsReadPublishedOffersOnly() throws Exception {
        Job published = saveJob(companyId, "Dev", JobStatus.PUBLISHED);
        mockMvc.perform(get("/api/v1/jobs/" + published.getId())).andExpect(status().isOk())
                .andExpect(jsonPath("$.title").value("Dev"))
                .andExpect(jsonPath("$.companyName").value("Acme"))
                .andExpect(jsonPath("$.applicationsCount").value(nullValue()))
                .andExpect(jsonPath("$.moderationReason").value(nullValue()))
                .andExpect(jsonPath("$.saved").value(nullValue()));

        for (JobStatus hidden : new JobStatus[]{JobStatus.DRAFT, JobStatus.CLOSED, JobStatus.MODERATED}) {
            Job job = saveJob(companyId, "Caché", hidden);
            job.setModerationReason("Secret");
            jobRepository.save(job);
            mockMvc.perform(get("/api/v1/jobs/" + job.getId())).andExpect(status().isNotFound());
            mockMvc.perform(get("/api/v1/jobs/" + job.getId() + "/cover")).andExpect(status().isNotFound());
        }
        mockMvc.perform(get("/api/v1/jobs/" + UUID.randomUUID())).andExpect(status().isNotFound());
        mockMvc.perform(get("/api/v1/jobs")).andExpect(status().isUnauthorized());
        mockMvc.perform(get("/api/v1/jobs/saved")).andExpect(status().isUnauthorized());
        mockMvc.perform(patch("/api/v1/jobs/" + published.getId()).contentType(MediaType.APPLICATION_JSON).content("{}"))
                .andExpect(status().isUnauthorized());
    }

    private ResultActions publish(String place) throws Exception {
        return mockMvc.perform(post("/api/v1/jobs").with(as(recruiterId, "RECRUITER"))
                .contentType(MediaType.APPLICATION_JSON).content("""
                        {"title": "Dev", "missions": "Concevoir et maintenir nos microservices.", "requiredSkills": ["Java"],
                         "experienceLevel": "SENIOR", "contractType": "CDI" %s}""".formatted(place)));
    }

    private ResultActions change(UUID jobId, String json) throws Exception {
        return mockMvc.perform(patch("/api/v1/jobs/" + jobId).with(as(recruiterId, "RECRUITER"))
                .contentType(MediaType.APPLICATION_JSON).content(json));
    }

    @Test
    void aSiteGivesItsAddressToTheOffer() throws Exception {
        publish(", \"siteId\": \"" + siteId + "\"").andExpect(status().isCreated())
                .andExpect(jsonPath("$.siteId").value(siteId.toString()))
                .andExpect(jsonPath("$.location").value("12 rue du Lac, Tunis"));
        UUID jobId = jobRepository.findAll().getFirst().getId();
        usage(siteId).andExpect(jsonPath("$.publishedOffers").value(1));
        usage(UUID.randomUUID()).andExpect(jsonPath("$.publishedOffers").value(0));

        // unchanged site: valid even though user-service does not know it any more
        BACKENDS.reset();
        companyWithASite();
        BACKENDS.respond("/internal/v1/companies/" + companyId + "/sites/" + siteId, 404, "");
        change(jobId, "{\"title\": \"Dev Java\", \"siteId\": \"%s\", \"location\": \"12 rue du Lac, Tunis\"}".formatted(siteId))
                .andExpect(status().isOk()).andExpect(jsonPath("$.siteId").value(siteId.toString()));

        mockMvc.perform(post("/api/v1/jobs/" + jobId + "/duplicate").with(as(recruiterId, "RECRUITER")))
                .andExpect(status().isCreated()).andExpect(jsonPath("$.siteId").value(siteId.toString()));

        change(jobId, "{\"location\": \"Sfax\"}").andExpect(status().isOk())
                .andExpect(jsonPath("$.location").value("Sfax")).andExpect(jsonPath("$.siteId").value(nullValue()));
        usage(siteId).andExpect(jsonPath("$.publishedOffers").value(0)); // the copy is a draft

        companyWithASite();
        change(jobId, "{\"siteId\": \"" + siteId + "\", \"location\": \"ignorée\"}").andExpect(status().isOk())
                .andExpect(jsonPath("$.location").value("12 rue du Lac, Tunis"));
        change(jobId, "{\"siteId\": null}").andExpect(status().isOk())
                .andExpect(jsonPath("$.siteId").value(nullValue()))
                .andExpect(jsonPath("$.location").value("12 rue du Lac, Tunis"));
    }

    private ResultActions usage(UUID site) throws Exception {
        return mockMvc.perform(get("/internal/v1/jobs/site-usage").param("siteId", site.toString())
                .with(as(new UUID(0, 0), "SERVICE"))).andExpect(status().isOk());
    }

    @Test
    void aSiteOfAnotherCompanyIsRefused() throws Exception {
        String foreign = "\"siteId\": \"" + UUID.randomUUID() + "\"";
        publish(", " + foreign).andExpect(status().isBadRequest()).andExpect(jsonPath("$.fieldErrors.siteId").isNotEmpty());
        assertThat(jobRepository.count()).isZero();
        Job job = saveJob(companyId, "Dev", JobStatus.PUBLISHED);
        change(job.getId(), "{" + foreign + "}").andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.fieldErrors.siteId").isNotEmpty());

        publish("").andExpect(status().isBadRequest()).andExpect(jsonPath("$.fieldErrors.location").isNotEmpty());
        BACKENDS.respond("/internal/v1/companies/" + companyId + "/sites/" + siteId, 500, "");
        publish(", \"siteId\": \"" + siteId + "\"").andExpect(status().isServiceUnavailable());
        mockMvc.perform(get("/internal/v1/jobs/site-usage").param("siteId", siteId.toString()).with(as(recruiterId, "RECRUITER")))
                .andExpect(status().isForbidden());
    }
}
