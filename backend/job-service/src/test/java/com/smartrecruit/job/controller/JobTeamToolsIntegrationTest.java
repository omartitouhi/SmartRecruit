package com.smartrecruit.job.controller;

import com.jayway.jsonpath.JsonPath;
import com.smartrecruit.job.model.Job;
import com.smartrecruit.job.model.JobStatus;
import com.smartrecruit.job.model.JobTemplate;
import com.smartrecruit.job.repository.JobTemplateRepository;
import com.smartrecruit.job.support.JobApiTest;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.ResultActions;

import java.time.Instant;
import java.util.List;
import java.util.UUID;
import java.util.stream.IntStream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.contains;
import static org.hamcrest.Matchers.containsInAnyOrder;
import static org.hamcrest.Matchers.empty;
import static org.hamcrest.Matchers.nullValue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** Templates (BE-JOB-13), screening questions (BE-JOB-09), contact of an offer (BE-JOB-16) and public API (BE-API-01). */
class JobTeamToolsIntegrationTest extends JobApiTest {

    private static final String QUESTIONS = """
            "screeningQuestions": [
              {"text": " Permis B ? ", "type": "YES_NO", "options": ["ignoré"], "expectedAnswer": "YES"},
              {"text": "Niveau ?", "type": "CHOICE", "options": ["A", "B"], "required": false, "expectedAnswer": "B"},
              {"text": "Motivation ?", "type": "TEXT"}]""";

    @Autowired
    private JobTemplateRepository templates;

    private final UUID recruiter = UUID.randomUUID();
    private final UUID rival = UUID.randomUUID();
    private final UUID companyId = UUID.randomUUID();
    private final UUID rivalCompany = UUID.randomUUID();

    @BeforeEach
    void twoCompanies() {
        templates.deleteAll();
        memberOfPremium(recruiter, companyId, "Acme");
        memberOfPremium(rival, rivalCompany, "Globex");
    }

    private ResultActions publish(String extra) throws Exception {
        return mockMvc.perform(post("/api/v1/jobs").with(as(recruiter, "RECRUITER")).contentType(MediaType.APPLICATION_JSON).content("""
                {"title": "Développeur Java", "missions": "Concevoir et maintenir nos microservices Spring Boot.",
                 "requiredSkills": ["Java"], "experienceLevel": "SENIOR", "contractType": "CDI", "location": "Tunis", %s}"""
                .formatted(extra)));
    }

    private UUID published(String extra) throws Exception {
        return UUID.fromString(JsonPath.read(publish(extra).andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString(), "$.id"));
    }

    private ResultActions edit(UUID jobId, String body) throws Exception {
        return mockMvc.perform(patch("/api/v1/jobs/" + jobId).with(as(recruiter, "RECRUITER"))
                .contentType(MediaType.APPLICATION_JSON).content(body));
    }

    private ResultActions view(UUID jobId, UUID account, String role) throws Exception {
        return mockMvc.perform(get("/api/v1/jobs/" + jobId).with(as(account, role))).andExpect(status().isOk());
    }

    // --- templates

    private ResultActions saveTemplate(UUID account, UUID jobId, String name) throws Exception {
        return mockMvc.perform(post("/api/v1/jobs/" + jobId + "/template").with(as(account, "RECRUITER"))
                .contentType(MediaType.APPLICATION_JSON).content("{\"name\": \"" + name + "\"}"));
    }

    private ResultActions templatesOf(UUID account) throws Exception {
        return mockMvc.perform(get("/api/v1/jobs/templates").with(as(account, "RECRUITER"))).andExpect(status().isOk());
    }

    @Test
    void aTemplateKeepsTheOfferAsItWasWhenSaved() throws Exception {
        UUID jobId = published(QUESTIONS);
        saveTemplate(recruiter, jobId, " Dev Java ").andExpect(status().isCreated()).andExpect(jsonPath("$.name").value("Dev Java"));
        saveTemplate(recruiter, jobId, "Autre").andExpect(status().isCreated());
        edit(jobId, "{\"title\": \"Architecte\"}").andExpect(status().isOk());

        templatesOf(recruiter).andExpect(jsonPath("$[*].name", contains("Autre", "Dev Java")))
                .andExpect(jsonPath("$[0].offer.title").value("Développeur Java"))
                .andExpect(jsonPath("$[0].offer.screeningQuestions[0].expectedAnswer").value("YES"));
    }

    @Test
    void templatesStayInsideTheirCompany() throws Exception {
        UUID jobId = saveJob(companyId, "Développeur Java", JobStatus.DRAFT).getId();
        saveTemplate(rival, jobId, "Vol").andExpect(status().isForbidden());
        saveTemplate(recruiter, UUID.randomUUID(), "Inconnue").andExpect(status().isNotFound());
        saveTemplate(recruiter, jobId, " ").andExpect(status().isBadRequest());
        saveTemplate(recruiter, jobId, "Dev").andExpect(status().isCreated());
        UUID id = templates.findAll().getFirst().getId();

        templatesOf(rival).andExpect(jsonPath("$", empty()));
        mockMvc.perform(delete("/api/v1/jobs/templates/" + id).with(as(rival, "RECRUITER"))).andExpect(status().isNotFound());
        assertThat(templates.existsById(id)).isTrue();
        mockMvc.perform(get("/api/v1/jobs/templates").with(as(recruiter, "CANDIDATE"))).andExpect(status().isForbidden());
        mockMvc.perform(delete("/api/v1/jobs/templates/" + id).with(as(recruiter, "RECRUITER"))).andExpect(status().isNoContent());
        assertThat(templates.count()).isZero();
    }

    @Test
    void aCompanyKeepsFiftyTemplatesAtMost() throws Exception {
        UUID jobId = saveJob(companyId, "Développeur Java", JobStatus.PUBLISHED).getId();
        templates.saveAll(IntStream.range(0, 50).mapToObj(i ->
                new JobTemplate(UUID.randomUUID(), companyId, "M" + i, "{}", recruiter, Instant.now())).toList());

        saveTemplate(recruiter, jobId, "De trop").andExpect(status().isConflict());
        assertThat(templates.count()).isEqualTo(50);
    }

    // --- screening questions

    @Test
    void expectedAnswersAreOnlyShownToTheCompanyAndAdmins() throws Exception {
        UUID jobId = published(QUESTIONS);

        view(jobId, recruiter, "RECRUITER").andExpect(jsonPath("$.screeningQuestions[*].expectedAnswer", contains("YES", "B", null)))
                .andExpect(jsonPath("$.screeningQuestions[0].text").value("Permis B ?"))
                .andExpect(jsonPath("$.screeningQuestions[0].options", empty()))
                .andExpect(jsonPath("$.screeningQuestions[*].required", contains(true, false, true)));
        view(jobId, UUID.randomUUID(), "ADMIN").andExpect(jsonPath("$.screeningQuestions[0].expectedAnswer").value("YES"));

        view(jobId, UUID.randomUUID(), "CANDIDATE").andExpect(jsonPath("$.screeningQuestions[1].options", contains("A", "B")))
                .andExpect(jsonPath("$.screeningQuestions[*].expectedAnswer", contains(nullValue(), nullValue(), nullValue())));
        view(jobId, rival, "RECRUITER")
                .andExpect(jsonPath("$.screeningQuestions[*].expectedAnswer", contains(nullValue(), nullValue(), nullValue())));
        mockMvc.perform(get("/api/v1/jobs/" + jobId)).andExpect(status().isOk())
                .andExpect(jsonPath("$.screeningQuestions[0].expectedAnswer").value(nullValue()));
        for (String role : List.of("CANDIDATE", "RECRUITER")) {
            mockMvc.perform(get("/api/v1/jobs").with(as(rival, role)))
                    .andExpect(jsonPath("$.content[0].screeningQuestions[0].text").value("Permis B ?"))
                    .andExpect(jsonPath("$.content[0].screeningQuestions[0].expectedAnswer").value(nullValue()));
        }
    }

    @Test
    void inconsistentScreeningQuestionsGet400() throws Exception {
        for (String question : List.of(
                "{\"text\": \" \", \"type\": \"TEXT\"}",
                "{\"type\": \"TEXT\"}",
                "{\"text\": \"Q\"}",
                "{\"text\": \"Q\", \"expectedAnswer\": \"YES\"}",
                "{\"text\": \"Q\", \"type\": \"CHOICE\"}",
                "{\"text\": \"Q\", \"type\": \"CHOICE\", \"options\": [\"A\", \"a \"]}",
                "{\"text\": \"Q\", \"type\": \"CHOICE\", \"options\": [\"A\", \" \"]}",
                "{\"text\": \"Q\", \"type\": \"CHOICE\", \"options\": [\"A\", \"B\"], \"expectedAnswer\": \"C\"}",
                "{\"text\": \"Q\", \"type\": \"YES_NO\", \"expectedAnswer\": \"Peut-être\"}",
                "{\"text\": \"Q\", \"type\": \"TEXT\", \"expectedAnswer\": \"Oui\"}",
                "null")) {
            publish("\"screeningQuestions\": [" + question + "]").andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.fieldErrors").isNotEmpty());
        }
        publish("\"screeningQuestions\": [" + "{\"text\": \"Q\", \"type\": \"TEXT\"},".repeat(5)
                + "{\"text\": \"Q\", \"type\": \"TEXT\"}]").andExpect(status().isBadRequest());
        assertThat(jobRepository.count()).isZero();
    }

    @Test
    void anEditedQuestionKeepsItsIdSoThatAnswersStillReferToIt() throws Exception {
        UUID jobId = published("\"screeningQuestions\": [{\"text\": \"Permis ?\", \"type\": \"YES_NO\", \"expectedAnswer\": \"NO\"}]");
        UUID questionId = jobRepository.findById(jobId).orElseThrow().questions().getFirst().id();

        edit(jobId, "{\"anonymous\": true, \"screeningQuestions\": [{\"id\": \"%s\", \"text\": \"Permis B ?\", \"type\": \"YES_NO\"}]}"
                .formatted(questionId)).andExpect(status().isOk())
                .andExpect(jsonPath("$.anonymous").value(true))
                .andExpect(jsonPath("$.screeningQuestions[0].id").value(questionId.toString()))
                .andExpect(jsonPath("$.screeningQuestions[0].text").value("Permis B ?"))
                .andExpect(jsonPath("$.screeningQuestions[0].expectedAnswer").value(nullValue()));
        Instant updated = reload(jobId).getUpdatedAt();
        edit(jobId, "{\"anonymous\": true, \"screeningQuestions\": [{\"id\": \"%s\", \"text\": \"Permis B ?\", \"type\": \"YES_NO\"}]}"
                .formatted(questionId)).andExpect(status().isOk());
        assertThat(reload(jobId).getUpdatedAt()).isEqualTo(updated);
        edit(jobId, "{\"screeningQuestions\": null}").andExpect(jsonPath("$.screeningQuestions", empty()));
        edit(jobId, "{\"anonymous\": null}").andExpect(status().isBadRequest());
    }

    // --- contact

    @Test
    void theContactIsTheAuthorOrAnotherMemberOfTheCompany() throws Exception {
        UUID colleague = UUID.randomUUID();
        String members = "/internal/v1/companies/" + companyId + "/members";
        BACKENDS.respond(members, 200, "[\"%s\", \"%s\"]".formatted(recruiter, colleague));

        publish("\"anonymous\": false").andExpect(jsonPath("$.contactRecruiterId").value(recruiter.toString()));
        UUID jobId = published("\"contactRecruiterId\": \"" + colleague + "\"");
        assertThat(reload(jobId).getContactRecruiterId()).isEqualTo(colleague);
        publish("\"contactRecruiterId\": \"" + rival + "\"").andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.fieldErrors.contactRecruiterId").isNotEmpty());

        edit(jobId, "{\"contactRecruiterId\": \"" + rival + "\"}").andExpect(status().isBadRequest());
        assertThat(reload(jobId).getContactRecruiterId()).isEqualTo(colleague);
        edit(jobId, "{\"contactRecruiterId\": \"" + recruiter + "\"}").andExpect(jsonPath("$.contactRecruiterId").value(recruiter.toString()));
        edit(jobId, "{\"contactRecruiterId\": null}").andExpect(jsonPath("$.contactRecruiterId").value(nullValue()));

        BACKENDS.respond(members, 503, "");
        edit(jobId, "{\"contactRecruiterId\": \"" + colleague + "\"}").andExpect(status().isServiceUnavailable());
        assertThat(reload(jobId).getContactRecruiterId()).isNull();
    }

    // --- public API

    @Test
    void anApiKeyOnlyReadsTheOffersOfItsCompany() throws Exception {
        Job mine = saveJob(companyId, "Développeur Java", JobStatus.PUBLISHED);
        Job draft = saveJob(companyId, "Brouillon", JobStatus.DRAFT);
        saveJob(rivalCompany, "Chez Globex", JobStatus.PUBLISHED);

        mockMvc.perform(get("/api/public/v1/jobs").with(as(companyId, "PARTNER"))).andExpect(status().isOk())
                .andExpect(jsonPath("$.totalElements").value(2))
                .andExpect(jsonPath("$.content[*].id", containsInAnyOrder(mine.getId().toString(), draft.getId().toString())))
                .andExpect(jsonPath("$.content[0].skills", contains("Java", "Spring")));
        mockMvc.perform(get("/api/public/v1/jobs").param("size", "1").param("page", "1").with(as(companyId, "PARTNER")))
                .andExpect(jsonPath("$.content.length()").value(1));
        mockMvc.perform(get("/api/public/v1/jobs").param("size", "101").with(as(companyId, "PARTNER"))).andExpect(status().isBadRequest());
        mockMvc.perform(get("/api/public/v1/jobs").with(as(companyId, "RECRUITER"))).andExpect(status().isForbidden());
        mockMvc.perform(get("/api/public/v1/jobs")).andExpect(status().isUnauthorized());
        mockMvc.perform(get("/api/v1/jobs/quota").with(as(companyId, "PARTNER"))).andExpect(status().isForbidden());
    }
}
