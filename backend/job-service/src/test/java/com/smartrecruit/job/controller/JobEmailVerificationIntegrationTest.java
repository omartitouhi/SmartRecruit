package com.smartrecruit.job.controller;

import com.smartrecruit.job.model.Job;
import com.smartrecruit.job.model.JobStatus;
import com.smartrecruit.job.support.JobApiTest;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;

import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.containsString;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * BE-AUTH-08: a recruiter whose email is not verified cannot publish (creation or status PUBLISHED).
 */
class JobEmailVerificationIntegrationTest extends JobApiTest {

    private static final String VALID_JOB = """
            {"title": "Développeur Java", "description": "Concevoir et maintenir nos microservices Spring Boot.",
             "requiredSkills": ["Java"], "experienceLevel": "SENIOR", "contractType": "CDI", "location": "Tunis"}
            """;

    private final UUID recruiterId = UUID.randomUUID();
    private final UUID companyId = UUID.randomUUID();

    @BeforeEach
    void recruiterHasACompany() {
        memberOf(recruiterId, companyId, "Acme");
    }

    @Test
    void unverifiedRecruiterCannotPublish() throws Exception {
        mockMvc.perform(post("/api/v1/jobs").with(as(recruiterId, "RECRUITER", false, true))
                        .contentType(MediaType.APPLICATION_JSON).content(VALID_JOB))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.message").value(containsString("confirmer votre adresse e-mail")));
        assertThat(jobRepository.count()).isZero();
    }

    @Test
    void forgedVerifiedFlagIsNotTrusted() throws Exception {
        mockMvc.perform(post("/api/v1/jobs").with(as(recruiterId, "RECRUITER", true, false))
                        .contentType(MediaType.APPLICATION_JSON).content(VALID_JOB))
                .andExpect(status().isForbidden());
    }

    @Test
    void verifiedRecruiterPublishes() throws Exception {
        mockMvc.perform(post("/api/v1/jobs").with(as(recruiterId, "RECRUITER", true, true))
                        .contentType(MediaType.APPLICATION_JSON).content(VALID_JOB))
                .andExpect(status().isCreated());
    }

    @Test
    void unverifiedRecruiterCannotPublishADraftButCanCloseAnOffer() throws Exception {
        Job draft = saveJob(companyId, "Brouillon", JobStatus.DRAFT);
        Job published = saveJob(companyId, "En ligne", JobStatus.PUBLISHED);

        mockMvc.perform(patch("/api/v1/jobs/" + draft.getId() + "/status").with(as(recruiterId, "RECRUITER", false, true))
                        .contentType(MediaType.APPLICATION_JSON).content("{\"status\": \"PUBLISHED\"}"))
                .andExpect(status().isForbidden());
        mockMvc.perform(patch("/api/v1/jobs/" + published.getId() + "/status").with(as(recruiterId, "RECRUITER", false, true))
                        .contentType(MediaType.APPLICATION_JSON).content("{\"status\": \"CLOSED\"}"))
                .andExpect(status().isOk());
        assertThat(reload(draft.getId()).getStatus()).isEqualTo(JobStatus.DRAFT);
    }
}
