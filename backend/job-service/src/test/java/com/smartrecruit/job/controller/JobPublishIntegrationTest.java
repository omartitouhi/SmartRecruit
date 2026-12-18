package com.smartrecruit.job.controller;

import com.smartrecruit.job.model.Job;
import com.smartrecruit.job.model.JobStatus;
import com.smartrecruit.job.support.JobApiTest;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.ResultActions;

import java.util.Collections;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * BE-JOB-01 — POST /api/v1/jobs. user-service is faked to resolve the recruiter's company.
 */
class JobPublishIntegrationTest extends JobApiTest {

    private static final String VALID_JOB = """
            {"title": "Développeur Java", "description": "Concevoir et maintenir nos microservices Spring Boot.",
             "requiredSkills": ["Java", "Spring Boot"], "experienceLevel": "SENIOR", "contractType": "CDI",
             "location": "Tunis"}
            """;

    private static final String ANALYZE = "/api/v1/ai/job-analysis/analyze";

    private final UUID recruiterId = UUID.randomUUID();
    private final UUID companyId = UUID.randomUUID();

    @BeforeEach
    void recruiterHasACompany() {
        memberOf(recruiterId, companyId, "Acme");
    }

    private ResultActions publish(String body, UUID accountId, String role) throws Exception {
        return mockMvc.perform(post("/api/v1/jobs").with(as(accountId, role))
                .contentType(MediaType.APPLICATION_JSON).content(body));
    }

    @Test
    void validOfferIsPublishedForTheRecruitersCompany() throws Exception {
        publish(VALID_JOB, recruiterId, "RECRUITER")
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.id").isNotEmpty())
                .andExpect(jsonPath("$.companyId").value(companyId.toString()))
                .andExpect(jsonPath("$.title").value("Développeur Java"))
                .andExpect(jsonPath("$.requiredSkills[1].name").value("Spring Boot"))
                .andExpect(jsonPath("$.experienceLevel").value("SENIOR"))
                .andExpect(jsonPath("$.contractType").value("CDI"))
                .andExpect(jsonPath("$.location").value("Tunis"))
                .andExpect(jsonPath("$.status").value("PUBLISHED"))
                .andExpect(jsonPath("$.publishedAt").isNotEmpty())
                .andExpect(jsonPath("$.updatedAt").isNotEmpty());

        Job saved = jobRepository.findAll().getFirst();
        assertThat(saved.getStatus()).isEqualTo(JobStatus.PUBLISHED);
        assertThat(saved.getCompanyId()).isEqualTo(companyId);
        assertThat(saved.getPublishedAt()).isNotNull();
        assertThat(BACKENDS.callsTo("/internal/v1/companies/by-member/" + recruiterId)).singleElement().satisfies(call -> {
            assertThat(call.role()).isEqualTo("SERVICE");
            assertThat(call.h2cUpgrade()).as("HTTP/1.1 only").isFalse();
        });
    }

    @Test
    void companyAndStatusSentByTheClientAreIgnored() throws Exception {
        UUID otherCompany = UUID.randomUUID();
        publish("""
                {"companyId": "%s", "status": "CLOSED", "title": "Développeur Java",
                 "description": "Concevoir et maintenir nos microservices Spring Boot.",
                 "requiredSkills": ["Java"], "experienceLevel": "SENIOR", "contractType": "CDI", "location": "Tunis"}
                """.formatted(otherCompany), recruiterId, "RECRUITER")
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.companyId").value(companyId.toString()))
                .andExpect(jsonPath("$.status").value("PUBLISHED"));
    }

    @Test
    void recruiterWithoutCompanyGets403() throws Exception {
        publish(VALID_JOB, UUID.randomUUID(), "RECRUITER").andExpect(status().isForbidden());
        assertThat(jobRepository.count()).isZero();
    }

    @Test
    void userServiceOutageGets503AndNothingIsStored() throws Exception {
        BACKENDS.respond("/internal/v1/companies/by-member/" + recruiterId, 500, "");

        publish(VALID_JOB, recruiterId, "RECRUITER").andExpect(status().isServiceUnavailable());
        assertThat(jobRepository.count()).isZero();
    }

    @Test
    void missingFieldsGet400WithEveryFieldError() throws Exception {
        publish("{}", recruiterId, "RECRUITER")
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.status").value(400))
                .andExpect(jsonPath("$.fieldErrors.title").isNotEmpty())
                .andExpect(jsonPath("$.fieldErrors.missions").isNotEmpty())
                .andExpect(jsonPath("$.fieldErrors.requiredSkills").isNotEmpty())
                .andExpect(jsonPath("$.fieldErrors.experienceLevel").isNotEmpty())
                .andExpect(jsonPath("$.fieldErrors.contractType").isNotEmpty())
                .andExpect(jsonPath("$.fieldErrors.location").isNotEmpty());
        assertThat(jobRepository.count()).isZero();
    }

    @Test
    void contractLimitsAreEnforced() throws Exception {
        publish("""
                {"title": "%s", "description": "trop court", "requiredSkills": [],
                 "experienceLevel": "SENIOR", "contractType": "CDI", "location": "%s"}
                """.formatted("t".repeat(256), "l".repeat(256)), recruiterId, "RECRUITER")
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.fieldErrors.title").isNotEmpty())
                .andExpect(jsonPath("$.fieldErrors.missions").isNotEmpty())
                .andExpect(jsonPath("$.fieldErrors.requiredSkills").isNotEmpty())
                .andExpect(jsonPath("$.fieldErrors.location").isNotEmpty());

        String fiftyOneSkills = String.join(",", Collections.nCopies(51, "\"Java\""));
        publish("""
                {"title": "Titre", "description": "%s", "requiredSkills": [%s],
                 "experienceLevel": "SENIOR", "contractType": "CDI", "location": "Tunis"}
                """.formatted("d".repeat(20001), fiftyOneSkills), recruiterId, "RECRUITER")
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.fieldErrors.description").isNotEmpty())
                .andExpect(jsonPath("$.fieldErrors.requiredSkills").isNotEmpty());

        publish("""
                {"title": "Titre", "description": "Une description suffisamment longue",
                 "requiredSkills": ["%s", " "], "experienceLevel": "SENIOR", "contractType": "CDI", "location": "Tunis"}
                """.formatted("s".repeat(101)), recruiterId, "RECRUITER")
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.fieldErrors['requiredSkills[0].name']").isNotEmpty())
                .andExpect(jsonPath("$.fieldErrors['requiredSkills[1].name']").isNotEmpty());
    }

    @Test
    void unknownEnumValueGets400() throws Exception {
        publish(VALID_JOB.replace("CDI", "BENEVOLAT"), recruiterId, "RECRUITER")
                .andExpect(status().isBadRequest());
    }

    @Test
    void htmlInFreeTextIsStrippedBeforeStorage() throws Exception {
        publish("""
                {"title": "Dev <b>Java</b>", "description": "Concevoir nos services <script>alert(1)</script>Spring Boot.",
                 "requiredSkills": ["<i>Java</i>"], "experienceLevel": "SENIOR", "contractType": "CDI", "location": "Tunis"}
                """, recruiterId, "RECRUITER")
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.title").value("Dev Java"))
                .andExpect(jsonPath("$.description").value("Concevoir nos services Spring Boot."))
                .andExpect(jsonPath("$.requiredSkills[0].name").value("Java"));
    }

    @Test
    void onlyRecruitersCanPublish() throws Exception {
        publish(VALID_JOB, UUID.randomUUID(), "CANDIDATE").andExpect(status().isForbidden());
        publish(VALID_JOB, UUID.randomUUID(), "ADMIN").andExpect(status().isForbidden());
        mockMvc.perform(post("/api/v1/jobs").contentType(MediaType.APPLICATION_JSON).content(VALID_JOB))
                .andExpect(status().isUnauthorized());
        assertThat(jobRepository.count()).isZero();
    }

    @Test
    void publishedOfferIsSentToTheAiForAnalysisInTheBackground() throws Exception {
        BACKENDS.respond(ANALYZE, 200, "{\"requiredSkills\": [\"Java\"], \"experienceLevel\": \"SENIOR\", \"seniority\": \"SENIOR\"}");

        publish(VALID_JOB, recruiterId, "RECRUITER").andExpect(status().isCreated());

        UUID jobId = jobRepository.findAll().getFirst().getId();
        assertThat(BACKENDS.awaitCallsTo(ANALYZE, 1)).singleElement().satisfies(call -> {
            assertThat(call.method()).isEqualTo("POST");
            assertThat(call.role()).isEqualTo("SERVICE");
            assertThat(call.h2cUpgrade()).isFalse();
            assertThat(call.body()).contains("\"jobId\":\"" + jobId + "\"", "\"title\":\"Développeur Java\"",
                    "Concevoir et maintenir nos microservices Spring Boot.");
        });
    }

    @Test
    void aiFailureNeverAffectsThePublication() throws Exception {
        BACKENDS.respond(ANALYZE, 500, "{\"detail\": \"boom\"}");

        publish(VALID_JOB, recruiterId, "RECRUITER")
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.status").value("PUBLISHED"));

        BACKENDS.awaitCallsTo(ANALYZE, 1);
        assertThat(jobRepository.count()).isEqualTo(1);
    }

    private static final String STRUCTURED_JOB = """
            {"title": "Développeur Java",
             "missions": "Concevoir et maintenir nos microservices Spring Boot.",
             "profile": "Trois ans d'expérience en Java.",
             "offer": "Télétravail partiel et mutuelle.",
             "requiredSkills": [{"name": "Java", "mandatory": true, "weight": 5, "minLevel": 4},
                                {"name": "Kafka", "mandatory": false, "weight": 2},
                                "Docker"],
             "experienceLevel": "SENIOR", "contractType": "CDI", "location": "Tunis"}
            """;

    @Test
    void offerWrittenInSectionsKeepsThemAndAConcatenatedDescription() throws Exception {
        BACKENDS.respond(ANALYZE, 200, "{\"requiredSkills\": [\"Java\"], \"experienceLevel\": \"SENIOR\", \"seniority\": \"SENIOR\"}");

        publish(STRUCTURED_JOB, recruiterId, "RECRUITER")
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.missions").value("Concevoir et maintenir nos microservices Spring Boot."))
                .andExpect(jsonPath("$.profile").value("Trois ans d'expérience en Java."))
                .andExpect(jsonPath("$.offer").value("Télétravail partiel et mutuelle."))
                .andExpect(jsonPath("$.description").value("""
                        Missions
                        Concevoir et maintenir nos microservices Spring Boot.

                        Profil recherché
                        Trois ans d'expérience en Java.

                        Ce que nous offrons
                        Télétravail partiel et mutuelle."""))
                .andExpect(jsonPath("$.requiredSkills[0].name").value("Java"))
                .andExpect(jsonPath("$.requiredSkills[0].mandatory").value(true))
                .andExpect(jsonPath("$.requiredSkills[0].weight").value(5))
                .andExpect(jsonPath("$.requiredSkills[0].minLevel").value(4))
                .andExpect(jsonPath("$.requiredSkills[1].mandatory").value(false))
                .andExpect(jsonPath("$.requiredSkills[1].weight").value(2))
                .andExpect(jsonPath("$.requiredSkills[1].minLevel").doesNotExist())
                .andExpect(jsonPath("$.requiredSkills[2].name").value("Docker"))
                .andExpect(jsonPath("$.requiredSkills[2].mandatory").value(true))
                .andExpect(jsonPath("$.requiredSkills[2].weight").value(3));

        assertThat(BACKENDS.awaitCallsTo(ANALYZE, 1)).singleElement().satisfies(call ->
                assertThat(call.body()).contains(
                        "\"missions\":\"Concevoir et maintenir nos microservices Spring Boot.\"",
                        "\"profile\":\"Trois ans d'expérience en Java.\"",
                        "\"offer\":\"Télétravail partiel et mutuelle.\"",
                        "\"description\":\"Missions\\nConcevoir"));
    }

    @Test
    void legacyDescriptionBecomesTheMissions() throws Exception {
        publish(VALID_JOB, recruiterId, "RECRUITER")
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.missions").value("Concevoir et maintenir nos microservices Spring Boot."))
                .andExpect(jsonPath("$.description").value("Concevoir et maintenir nos microservices Spring Boot."))
                .andExpect(jsonPath("$.profile").doesNotExist())
                .andExpect(jsonPath("$.offer").doesNotExist());
    }

    @Test
    void offerWithoutAnyMandatorySkillGets400() throws Exception {
        publish(VALID_JOB.replace("[\"Java\", \"Spring Boot\"]",
                        "[{\"name\": \"Java\", \"mandatory\": false}, {\"name\": \"Kafka\", \"mandatory\": false}]"),
                recruiterId, "RECRUITER")
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.fieldErrors.requiredSkills").value("Au moins une compétence doit être obligatoire"));
        assertThat(jobRepository.count()).isZero();
    }

    @Test
    void skillWeightAndLevelMustBeBetweenOneAndFive() throws Exception {
        publish(STRUCTURED_JOB.replace("\"weight\": 5", "\"weight\": 6").replace("\"minLevel\": 4", "\"minLevel\": 0"),
                recruiterId, "RECRUITER")
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.fieldErrors['requiredSkills[0].weight']").isNotEmpty())
                .andExpect(jsonPath("$.fieldErrors['requiredSkills[0].minLevel']").isNotEmpty());
    }

    @Test
    void sectionsTooLongOnceConcatenatedGet400() throws Exception {
        publish(STRUCTURED_JOB.replace("Trois ans d'expérience en Java.", "p".repeat(19990)), recruiterId, "RECRUITER")
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.fieldErrors.missions").isNotEmpty());
        assertThat(jobRepository.count()).isZero();
    }

    @Test
    void nullSkillIsRejected() throws Exception {
        publish(VALID_JOB.replace("[\"Java\", \"Spring Boot\"]", "[null]"), recruiterId, "RECRUITER")
                .andExpect(status().isBadRequest());
    }

    @Test
    void rejectedRequestsDoNotTriggerAnyAnalysis() throws Exception {
        publish("{}", recruiterId, "RECRUITER").andExpect(status().isBadRequest());
        publish(VALID_JOB, UUID.randomUUID(), "RECRUITER").andExpect(status().isForbidden());

        assertThat(BACKENDS.callsTo(ANALYZE)).isEmpty();
    }
}
