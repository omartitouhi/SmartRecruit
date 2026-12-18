package com.smartrecruit.job.controller;

import com.smartrecruit.job.model.ContractType;
import com.smartrecruit.job.model.ExperienceLevel;
import com.smartrecruit.job.model.Job;
import com.smartrecruit.job.model.JobSkill;
import com.smartrecruit.job.model.JobStatus;
import com.smartrecruit.job.support.JobApiTest;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.ResultActions;

import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * BE-JOB-02 — PATCH /api/v1/jobs/{id} (JSON merge patch).
 */
class JobUpdateIntegrationTest extends JobApiTest {

    private static final String ANALYZE = "/api/v1/ai/job-analysis/analyze";

    private final UUID recruiterId = UUID.randomUUID();
    private final UUID companyId = UUID.randomUUID();
    private Job job;

    @BeforeEach
    void recruiterOwnsAPublishedJob() {
        memberOf(recruiterId, companyId, "Acme");
        job = saveJob(companyId, "Développeur Java", JobStatus.PUBLISHED);
    }

    private ResultActions patchJob(UUID id, String body, UUID accountId, String role) throws Exception {
        return mockMvc.perform(patch("/api/v1/jobs/" + id).with(as(accountId, role))
                .contentType(MediaType.APPLICATION_JSON).content(body));
    }

    private ResultActions patchJob(String body) throws Exception {
        return patchJob(job.getId(), body, recruiterId, "RECRUITER");
    }

    private Job reload() {
        return reload(job.getId());
    }

    @Test
    void onlyTheSentFieldsChangeAndTheEditIsTimestamped() throws Exception {
        patchJob("{\"title\": \"Lead Java\", \"contractType\": \"CDD\"}")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value(job.getId().toString()))
                .andExpect(jsonPath("$.title").value("Lead Java"))
                .andExpect(jsonPath("$.contractType").value("CDD"))
                .andExpect(jsonPath("$.location").value("Tunis"))
                .andExpect(jsonPath("$.status").value("PUBLISHED"))
                .andExpect(jsonPath("$.publishedAt").value("2026-10-01T09:00:00Z"));

        Job saved = reload();
        assertThat(saved.getTitle()).isEqualTo("Lead Java");
        assertThat(saved.getContractType()).isEqualTo(ContractType.CDD);
        assertThat(skillNames(saved)).containsExactly("Java", "Spring");
        assertThat(saved.getDescription()).isEqualTo(job.getDescription());
        assertThat(saved.getUpdatedAt()).isAfter(Instant.parse("2026-10-01T09:00:00Z"));
        assertThat(saved.getPublishedAt()).isEqualTo(Instant.parse("2026-10-01T09:00:00Z"));
    }

    @Test
    void allEditableFieldsCanBeReplaced() throws Exception {
        patchJob("""
                {"title": "Architecte", "description": "Piloter l'architecture de nos services.",
                 "requiredSkills": ["Kafka", "Kubernetes"], "experienceLevel": "LEAD", "contractType": "FREELANCE",
                 "location": "Sfax"}
                """)
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.requiredSkills.length()").value(2))
                .andExpect(jsonPath("$.requiredSkills[0].name").value("Kafka"))
                .andExpect(jsonPath("$.experienceLevel").value("LEAD"))
                .andExpect(jsonPath("$.location").value("Sfax"));

        Job saved = reload();
        assertThat(skillNames(saved)).containsExactly("Kafka", "Kubernetes");
        assertThat(saved.getDescription()).isEqualTo("Piloter l'architecture de nos services.");
    }

    @Test
    void statusCompanyAndIdInTheBodyAreNotEditable() throws Exception {
        patchJob("{\"status\": \"CLOSED\", \"companyId\": \"%s\", \"id\": \"%s\", \"publishedAt\": null, \"location\": \"Sfax\"}"
                .formatted(UUID.randomUUID(), UUID.randomUUID()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("PUBLISHED"))
                .andExpect(jsonPath("$.companyId").value(companyId.toString()))
                .andExpect(jsonPath("$.id").value(job.getId().toString()))
                .andExpect(jsonPath("$.location").value("Sfax"));
    }

    @Test
    void changingTitleDescriptionOrSkillsAsksTheAiForANewAnalysis() throws Exception {
        patchJob("{\"title\": \"Lead Java\"}").andExpect(status().isOk());
        patchJob("{\"requiredSkills\": [\"Kafka\"]}").andExpect(status().isOk());

        String thisJob = "\"jobId\":\"" + job.getId() + "\"";
        // A late async analysis from a previous test may also arrive: only this offer's calls are counted.
        await().atMost(Duration.ofSeconds(5)).until(() -> BACKENDS.callsTo(ANALYZE).stream().filter(c -> c.body().contains(thisJob)).count() >= 2);
        assertThat(BACKENDS.callsTo(ANALYZE).stream().filter(c -> c.body().contains(thisJob)).toList())
                .hasSize(2).allSatisfy(call -> assertThat(call.role()).isEqualTo("SERVICE"));
        // The two analyses run asynchronously: their arrival order is not guaranteed.
        assertThat(BACKENDS.callsTo(ANALYZE)).anySatisfy(call -> assertThat(call.body()).contains("\"title\":\"Lead Java\""));
    }

    @Test
    void changingAFactComparedWithCandidatePreferencesAsksForANewAnalysis() throws Exception {
        patchJob("{\"location\": \"Sfax\", \"salaryMax\": 4000, \"workMode\": \"HYBRID\"}").andExpect(status().isOk());

        String thisJob = "\"jobId\":\"" + job.getId() + "\"";
        await().atMost(Duration.ofSeconds(5)).until(() -> BACKENDS.callsTo(ANALYZE).stream().anyMatch(c -> c.body().contains(thisJob)));
        assertThat(BACKENDS.callsTo(ANALYZE)).anySatisfy(call -> assertThat(call.body()).contains(thisJob,
                "\"location\":\"Sfax\"", "\"salaryMax\":4000", "\"workMode\":\"HYBRID\"",
                "\"requiredSkills\":[{\"name\":\"Java\",\"mandatory\":true,\"weight\":3,\"minLevel\":null}"));
    }

    @Test
    void otherChangesOrIdenticalValuesDoNotTriggerAnalysisNorTouchUpdatedAt() throws Exception {
        patchJob("{\"experienceLevel\": \"JUNIOR\"}").andExpect(status().isOk());
        Instant afterDetails = reload().getUpdatedAt();
        assertThat(afterDetails).isAfter(Instant.parse("2026-10-01T09:00:00Z"));

        patchJob("{\"title\": \"Développeur Java\", \"requiredSkills\": [\"Java\", \"Spring\"], \"experienceLevel\": \"JUNIOR\"}")
                .andExpect(status().isOk());
        patchJob("{}").andExpect(status().isOk());

        assertThat(reload().getUpdatedAt()).isEqualTo(afterDetails);
        // A later real change is the only analysis request ever made.
        patchJob("{\"title\": \"Nouveau titre\"}").andExpect(status().isOk());
        assertThat(BACKENDS.awaitCallsTo(ANALYZE, 1)).hasSize(1);
        assertThat(BACKENDS.callsTo(ANALYZE).getFirst().body()).contains("Nouveau titre");
    }

    @Test
    void aiFailureNeverAffectsTheEdit() throws Exception {
        BACKENDS.respond(ANALYZE, 500, "");

        patchJob("{\"title\": \"Lead Java\"}").andExpect(status().isOk()).andExpect(jsonPath("$.title").value("Lead Java"));

        BACKENDS.awaitCallsTo(ANALYZE, 1);
        assertThat(reload().getTitle()).isEqualTo("Lead Java");
    }

    @Test
    void draftOffersCanBeEdited() throws Exception {
        Job draft = saveJob(companyId, "Brouillon", JobStatus.DRAFT);

        patchJob(draft.getId(), "{\"title\": \"Brouillon revu\"}", recruiterId, "RECRUITER")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("DRAFT"));
    }

    @Test
    void offerOfAnotherCompanyGets403AndStaysUntouched() throws Exception {
        UUID otherRecruiter = UUID.randomUUID();
        memberOf(otherRecruiter, UUID.randomUUID(), "Globex");

        patchJob(job.getId(), "{\"title\": \"Piraté\"}", otherRecruiter, "RECRUITER").andExpect(status().isForbidden());

        assertThat(reload().getTitle()).isEqualTo("Développeur Java");
        // A late async analysis from a previous test may also arrive: only this offer's calls count.
        assertThat(BACKENDS.callsTo(ANALYZE)).noneMatch(call -> call.body().contains(job.getId().toString()));
    }

    @Test
    void recruiterWithoutCompanyGets403() throws Exception {
        patchJob(job.getId(), "{\"title\": \"X\"}", UUID.randomUUID(), "RECRUITER").andExpect(status().isForbidden());
    }

    @Test
    void unknownOfferGets404() throws Exception {
        patchJob(UUID.randomUUID(), "{\"title\": \"X\"}", recruiterId, "RECRUITER").andExpect(status().isNotFound());
    }

    @Test
    void closedAndModeratedOffersGet409() throws Exception {
        Job closed = saveJob(companyId, "Clôturée", JobStatus.CLOSED);
        Job moderated = saveJob(companyId, "Modérée", JobStatus.MODERATED);

        patchJob(closed.getId(), "{\"title\": \"X\"}", recruiterId, "RECRUITER").andExpect(status().isConflict());
        patchJob(moderated.getId(), "{\"title\": \"X\"}", recruiterId, "RECRUITER").andExpect(status().isConflict());

        assertThat(jobRepository.findById(closed.getId()).orElseThrow().getTitle()).isEqualTo("Clôturée");
    }

    @Test
    void userServiceOutageGets503() throws Exception {
        BACKENDS.respond("/internal/v1/companies/by-member/" + recruiterId, 500, "");

        patchJob("{\"title\": \"Lead Java\"}").andExpect(status().isServiceUnavailable());
        assertThat(reload().getTitle()).isEqualTo("Développeur Java");
    }

    @Test
    void mandatoryFieldsCannotBeRemoved() throws Exception {
        patchJob("{\"title\": null, \"requiredSkills\": null, \"contractType\": null, \"location\": null}")
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.fieldErrors.title").isNotEmpty())
                .andExpect(jsonPath("$.fieldErrors.requiredSkills").isNotEmpty())
                .andExpect(jsonPath("$.fieldErrors.contractType").isNotEmpty())
                .andExpect(jsonPath("$.fieldErrors.location").isNotEmpty());
        assertThat(reload().getTitle()).isEqualTo("Développeur Java");
    }

    @Test
    void invalidValuesGet400WithFieldErrorsAndNothingIsApplied() throws Exception {
        String fiftyOneSkills = String.join(",", Collections.nCopies(51, "\"Java\""));
        patchJob("{\"title\": \"  \", \"description\": \"trop court\", \"location\": \"%s\", \"requiredSkills\": [%s]}"
                .formatted("l".repeat(256), fiftyOneSkills))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.fieldErrors.title").isNotEmpty())
                .andExpect(jsonPath("$.fieldErrors.description").isNotEmpty())
                .andExpect(jsonPath("$.fieldErrors.location").isNotEmpty())
                .andExpect(jsonPath("$.fieldErrors.requiredSkills").isNotEmpty());

        patchJob("{\"requiredSkills\": [\" \", \"%s\"]}".formatted("s".repeat(101)))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.fieldErrors['requiredSkills[0].name']").isNotEmpty())
                .andExpect(jsonPath("$.fieldErrors['requiredSkills[1].name']").isNotEmpty());

        Job saved = reload();
        assertThat(saved.getTitle()).isEqualTo("Développeur Java");
        assertThat(skillNames(saved)).containsExactly("Java", "Spring");
    }

    @Test
    void malformedBodiesGet400() throws Exception {
        patchJob("{\"experienceLevel\": \"GOD\"}").andExpect(status().isBadRequest());
        patchJob("{\"requiredSkills\": \"Java\"}").andExpect(status().isBadRequest());
        patchJob("[]").andExpect(status().isBadRequest());
        patchJob("{\"title\": ").andExpect(status().isBadRequest());
    }

    @Test
    void htmlInPatchedTextIsStripped() throws Exception {
        patchJob("{\"title\": \"Lead <b>Java</b><script>alert(1)</script>\", \"requiredSkills\": [\"<i>Kafka</i>\"]}")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.title").value("Lead Java"))
                .andExpect(jsonPath("$.requiredSkills[0].name").value("Kafka"));
        assertThat(skillNames(reload())).containsExactly("Kafka");
    }

    /** A row as stored before BE-JOB-17/18: description only, skills without flag nor weight. */
    private Job saveLegacyJob() {
        return jobRepository.save(Job.builder()
                .id(UUID.randomUUID()).companyId(companyId).title("Offre historique")
                .description("Une description historique assez longue")
                .requiredSkills(new ArrayList<>(List.of(new JobSkill("Java", null, null, null))))
                .experienceLevel(ExperienceLevel.SENIOR).contractType(ContractType.CDI)
                .location("Tunis").status(JobStatus.PUBLISHED)
                .publishedAt(Instant.parse("2026-10-01T09:00:00Z")).updatedAt(Instant.parse("2026-10-01T09:00:00Z"))
                .build());
    }

    @Test
    void legacyOfferReadsItsDescriptionAsMissionsAndItsSkillsAsMandatory() throws Exception {
        Job legacy = saveLegacyJob();

        mockMvc.perform(get("/api/v1/jobs/" + legacy.getId()).with(as(UUID.randomUUID(), "CANDIDATE")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.description").value("Une description historique assez longue"))
                .andExpect(jsonPath("$.missions").value("Une description historique assez longue"))
                .andExpect(jsonPath("$.profile").doesNotExist())
                .andExpect(jsonPath("$.requiredSkills[0].name").value("Java"))
                .andExpect(jsonPath("$.requiredSkills[0].mandatory").value(true))
                .andExpect(jsonPath("$.requiredSkills[0].weight").value(3));
    }

    @Test
    void addingAProfileToALegacyOfferKeepsItsDescriptionAsMissions() throws Exception {
        Job legacy = saveLegacyJob();

        patchJob(legacy.getId(), "{\"profile\": \"Cinq ans de Java.\"}", recruiterId, "RECRUITER")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.missions").value("Une description historique assez longue"))
                .andExpect(jsonPath("$.profile").value("Cinq ans de Java."))
                .andExpect(jsonPath("$.description").value(
                        "Missions\nUne description historique assez longue\n\nProfil recherché\nCinq ans de Java."));

        Job saved = reload(legacy.getId());
        assertThat(saved.getMissions()).isEqualTo("Une description historique assez longue");
        assertThat(saved.getProfile()).isEqualTo("Cinq ans de Java.");

        patchJob(legacy.getId(), "{\"profile\": null}", recruiterId, "RECRUITER")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.profile").doesNotExist())
                .andExpect(jsonPath("$.description").value("Une description historique assez longue"));
    }

    @Test
    void sectionsCanBeReplacedAndTheirChangeIsAnalysed() throws Exception {
        patchJob("{\"missions\": \"Piloter l'architecture de nos services.\", \"offer\": \"Prime annuelle.\"}")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.missions").value("Piloter l'architecture de nos services."))
                .andExpect(jsonPath("$.offer").value("Prime annuelle."))
                .andExpect(jsonPath("$.description").value(
                        "Missions\nPiloter l'architecture de nos services.\n\nCe que nous offrons\nPrime annuelle."));

        String thisJob = "\"jobId\":\"" + job.getId() + "\"";
        await().atMost(Duration.ofSeconds(5)).until(() -> BACKENDS.callsTo(ANALYZE).stream().anyMatch(c -> c.body().contains(thisJob)));
        assertThat(BACKENDS.callsTo(ANALYZE)).anySatisfy(call ->
                assertThat(call.body()).contains(thisJob, "\"offer\":\"Prime annuelle.\""));
    }

    @Test
    void sameSectionsOrMissingMissionsAreHandled() throws Exception {
        Instant before = reload().getUpdatedAt();
        patchJob("{\"missions\": \"%s\"}".formatted(job.getDescription())).andExpect(status().isOk());
        assertThat(reload().getUpdatedAt()).isEqualTo(before);

        patchJob("{\"missions\": null}").andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.fieldErrors.missions").isNotEmpty());
        patchJob("{\"missions\": \"court\"}").andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.fieldErrors.missions").isNotEmpty());
        patchJob("{\"offer\": \"%s\"}".formatted("o".repeat(19990))).andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.fieldErrors.missions").isNotEmpty());
    }

    @Test
    void weightChangeBumpsUpdatedAtAndAtLeastOneSkillStaysMandatory() throws Exception {
        Instant before = reload().getUpdatedAt();
        // Same skills in the old string form: mandatory, weight 3, nothing changes.
        patchJob("{\"requiredSkills\": [{\"name\": \"Java\"}, {\"name\": \"Spring\", \"weight\": 3, \"mandatory\": true}]}")
                .andExpect(status().isOk());
        assertThat(reload().getUpdatedAt()).isEqualTo(before);

        patchJob("{\"requiredSkills\": [{\"name\": \"Java\", \"weight\": 5}, {\"name\": \"Spring\", \"mandatory\": false, \"minLevel\": 2}]}")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.requiredSkills[0].weight").value(5))
                .andExpect(jsonPath("$.requiredSkills[1].mandatory").value(false))
                .andExpect(jsonPath("$.requiredSkills[1].minLevel").value(2));
        Job saved = reload();
        assertThat(saved.getUpdatedAt()).isAfter(before);
        assertThat(saved.getRequiredSkills().get(0).getWeight()).isEqualTo(5);

        patchJob("{\"requiredSkills\": [{\"name\": \"Java\", \"mandatory\": false}]}")
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.fieldErrors.requiredSkills").value("Au moins une compétence doit être obligatoire"));
        patchJob("{\"requiredSkills\": [{\"name\": \"Java\", \"weight\": 0}]}")
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.fieldErrors['requiredSkills[0].weight']").isNotEmpty());
    }

    @Test
    void legacySkillsComparedWithTheirDefaults() throws Exception {
        Job legacy = saveLegacyJob();
        patchJob(legacy.getId(), "{\"requiredSkills\": [\"Java\"]}", recruiterId, "RECRUITER").andExpect(status().isOk());
        assertThat(reload(legacy.getId()).getUpdatedAt()).isEqualTo(Instant.parse("2026-10-01T09:00:00Z"));
    }

    @Test
    void duplicatingALegacyOfferCopiesItsDescriptionAsMissions() throws Exception {
        Job legacy = saveLegacyJob();
        mockMvc.perform(post("/api/v1/jobs/" + legacy.getId() + "/duplicate").with(as(recruiterId, "RECRUITER")))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.missions").value("Une description historique assez longue"))
                .andExpect(jsonPath("$.description").value("Une description historique assez longue"))
                .andExpect(jsonPath("$.requiredSkills[0].weight").value(3));
    }

    @Test
    void onlyRecruitersCanEdit() throws Exception {
        patchJob(job.getId(), "{\"title\": \"X\"}", UUID.randomUUID(), "CANDIDATE").andExpect(status().isForbidden());
        patchJob(job.getId(), "{\"title\": \"X\"}", UUID.randomUUID(), "ADMIN").andExpect(status().isForbidden());
        mockMvc.perform(patch("/api/v1/jobs/" + job.getId()).contentType(MediaType.APPLICATION_JSON).content("{}"))
                .andExpect(status().isUnauthorized());
    }
}
