package com.smartrecruit.job.controller;

import com.jayway.jsonpath.JsonPath;
import com.smartrecruit.job.model.Job;
import com.smartrecruit.job.model.JobStatus;
import com.smartrecruit.job.support.JobApiTest;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.ResultActions;

import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.contains;
import static org.hamcrest.Matchers.containsInAnyOrder;
import static org.hamcrest.Matchers.empty;
import static org.hamcrest.Matchers.nullValue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** Enriched offer: required languages and minimum education (BE-JOB-19). */
class JobExtrasIntegrationTest extends JobApiTest {

    private static final String ANALYZE = "/api/v1/ai/job-analysis/analyze";

    private final UUID recruiterId = UUID.randomUUID();
    private final UUID companyId = UUID.randomUUID();
    private final UUID candidateId = UUID.randomUUID();

    @BeforeEach
    void recruiterHasACompany() {
        memberOf(recruiterId, companyId, "Acme");
        BACKENDS.respond(ANALYZE, 200, "{}");
    }

    private ResultActions publish(String contract, String extraFields) throws Exception {
        return mockMvc.perform(post("/api/v1/jobs").with(as(recruiterId, "RECRUITER"))
                .contentType(MediaType.APPLICATION_JSON).content("""
                        {"title": "Développeur Java", "missions": "Concevoir et maintenir nos microservices Spring Boot.",
                         "requiredSkills": ["Java"], "experienceLevel": "SENIOR", "contractType": "%s", "location": "Tunis"%s}
                        """.formatted(contract, extraFields.isEmpty() ? "" : ", " + extraFields)));
    }

    private UUID published(String contract, String extraFields) throws Exception {
        return idOf(publish(contract, extraFields).andExpect(status().isCreated()));
    }

    private static UUID idOf(ResultActions result) throws Exception {
        return UUID.fromString(JsonPath.read(result.andReturn().getResponse().getContentAsString(), "$.id"));
    }

    private ResultActions patchJob(UUID jobId, String body) throws Exception {
        return mockMvc.perform(patch("/api/v1/jobs/" + jobId).with(as(recruiterId, "RECRUITER"))
                .contentType(MediaType.APPLICATION_JSON).content(body));
    }

    private ResultActions detail(UUID jobId) throws Exception {
        return mockMvc.perform(get("/api/v1/jobs/" + jobId).with(as(candidateId, "CANDIDATE"))).andExpect(status().isOk());
    }

    private ResultActions duplicate(UUID jobId) throws Exception {
        return mockMvc.perform(post("/api/v1/jobs/" + jobId + "/duplicate").with(as(recruiterId, "RECRUITER")))
                .andExpect(status().isCreated());
    }

    private void assertSearchFinds(String parameter, String value, UUID... expected) throws Exception {
        mockMvc.perform(get("/api/v1/jobs").param(parameter, value).with(as(candidateId, "CANDIDATE")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalElements").value(expected.length))
                .andExpect(jsonPath("$.content[*].id",
                        containsInAnyOrder(List.of(expected).stream().map(UUID::toString).toArray())));
    }

    // --- required languages and minimum education (BE-JOB-19)

    @Test
    void languagesAndEducationAreStoredInOrderAndSentToTheAi() throws Exception {
        UUID id = published("CDI", """
                "requiredLanguages": [{"language": " Français ", "minLevel": "C1"}, {"language": "Anglais", "minLevel": "B2"}],
                "minEducation": "BAC_5\"""");

        detail(id).andExpect(jsonPath("$.requiredLanguages[*].language", contains("Français", "Anglais")))
                .andExpect(jsonPath("$.requiredLanguages[*].minLevel", contains("C1", "B2")))
                .andExpect(jsonPath("$.minEducation").value("BAC_5"));
        assertThat(BACKENDS.awaitCallsTo(ANALYZE, 1).getFirst().body()).contains(
                "\"requiredLanguages\":[{\"language\":\"Français\",\"minLevel\":\"C1\"},{\"language\":\"Anglais\",\"minLevel\":\"B2\"}]",
                "\"minEducation\":\"BAC_5\"");
    }

    @Test
    void languagesAndEducationAreOptionalAndThenLeftOutOfTheAnalysis() throws Exception {
        publish("CDI", "\"requiredLanguages\": null").andExpect(status().isCreated())
                .andExpect(jsonPath("$.requiredLanguages", empty()))
                .andExpect(jsonPath("$.minEducation").value(nullValue()));

        assertThat(BACKENDS.awaitCallsTo(ANALYZE, 1).getFirst().body())
                .doesNotContain("requiredLanguages", "minEducation");
    }

    @Test
    void invalidLanguagesAndEducationGet400() throws Exception {
        publish("CDI", """
                "requiredLanguages": [{"language": "Anglais", "minLevel": "Z9"}, {"language": " ", "minLevel": "B2"},
                                      {"language": "Allemand"}, null]""")
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.fieldErrors['requiredLanguages[0].minLevel']").isNotEmpty())
                .andExpect(jsonPath("$.fieldErrors['requiredLanguages[1].language']").isNotEmpty())
                .andExpect(jsonPath("$.fieldErrors['requiredLanguages[2].minLevel']").isNotEmpty())
                .andExpect(jsonPath("$.fieldErrors['requiredLanguages[3]']").isNotEmpty());
        publish("CDI", "\"requiredLanguages\": [" + "{\"language\": \"L\", \"minLevel\": \"A1\"},".repeat(10)
                + "{\"language\": \"L\", \"minLevel\": \"A1\"}]")
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.fieldErrors.requiredLanguages").isNotEmpty());
        publish("CDI", """
                "requiredLanguages": [{"language": "Anglais", "minLevel": "B2"}, {"language": "anglais", "minLevel": "C1"}]""")
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.fieldErrors.requiredLanguages").isNotEmpty());
        publish("CDI", "\"minEducation\": \"DOCTORAT\"").andExpect(status().isBadRequest());

        assertThat(jobRepository.count()).isZero();
    }

    @Test
    void patchingLanguagesOrEducationAsksForANewAnalysisOnlyWhenTheyChange() throws Exception {
        UUID id = published("CDI", "\"requiredLanguages\": [{\"language\": \"Anglais\", \"minLevel\": \"B2\"}]");
        BACKENDS.awaitCallsTo(ANALYZE, 1);

        patchJob(id, "{\"requiredLanguages\": [{\"language\": \"Anglais\", \"minLevel\": \"C1\"}]}")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.requiredLanguages[0].minLevel").value("C1"));
        assertThat(BACKENDS.awaitCallsTo(ANALYZE, 2).getLast().body()).contains("\"minLevel\":\"C1\"");

        patchJob(id, "{\"minEducation\": \"BAC_3\"}").andExpect(status().isOk());
        assertThat(BACKENDS.awaitCallsTo(ANALYZE, 3).getLast().body()).contains("\"minEducation\":\"BAC_3\"");

        String updatedAt = reload(id).getUpdatedAt().toString();
        patchJob(id, "{\"requiredLanguages\": [{\"language\": \"Anglais\", \"minLevel\": \"C1\"}], \"minEducation\": \"BAC_3\"}")
                .andExpect(status().isOk());
        assertThat(reload(id).getUpdatedAt()).hasToString(updatedAt);

        patchJob(id, "{\"requiredLanguages\": null, \"minEducation\": null}").andExpect(status().isOk())
                .andExpect(jsonPath("$.requiredLanguages", empty()))
                .andExpect(jsonPath("$.minEducation").value(nullValue()));
        assertThat(BACKENDS.awaitCallsTo(ANALYZE, 4)).hasSize(4);

        patchJob(id, "{\"requiredLanguages\": [{\"language\": \"Anglais\", \"minLevel\": \"??\"}]}")
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.fieldErrors['requiredLanguages[0].minLevel']").isNotEmpty());
    }

    @Test
    void searchFiltersOnARequiredLanguageIgnoringCase() throws Exception {
        UUID english = published("CDI", "\"requiredLanguages\": [{\"language\": \"Anglais\", \"minLevel\": \"B2\"}]");
        UUID both = published("CDI", """
                "requiredLanguages": [{"language": "Allemand", "minLevel": "A2"}, {"language": "ANGLAIS", "minLevel": "C1"}]""");
        published("CDI", "");

        assertSearchFinds("language", " anglais ", english, both);
        assertSearchFinds("language", "allemand", both);
        assertSearchFinds("language", "Angl");
    }

    @Test
    void offersCreatedBeforeTheFeatureStayReadableAndEditable() throws Exception {
        Job legacy = saveJob(companyId, "Ancienne offre", JobStatus.PUBLISHED);

        detail(legacy.getId()).andExpect(jsonPath("$.requiredLanguages", empty()))
                .andExpect(jsonPath("$.minEducation").value(nullValue()));
        patchJob(legacy.getId(), "{\"location\": \"Sfax\"}").andExpect(status().isOk());
    }

    @Test
    void duplicateCopiesTheEnrichedFields() throws Exception {
        UUID source = published("CDI", """
                "requiredLanguages": [{"language": "Anglais", "minLevel": "B2"}], "minEducation": "BAC_5\"""");

        duplicate(source).andExpect(jsonPath("$.requiredLanguages[0].language").value("Anglais"))
                .andExpect(jsonPath("$.minEducation").value("BAC_5"));
    }
}
