package com.smartrecruit.job.controller;

import jakarta.persistence.EntityManagerFactory;
import com.jayway.jsonpath.JsonPath;
import com.smartrecruit.job.model.Job;
import com.smartrecruit.job.model.JobCover;
import com.smartrecruit.job.model.JobStatus;
import com.smartrecruit.job.support.JobApiTest;
import org.hibernate.SessionFactory;
import org.hibernate.stat.Statistics;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.ResultActions;

import java.util.List;
import java.util.UUID;
import java.util.stream.Collectors;
import java.util.stream.IntStream;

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

/** Enriched offer: required languages and minimum education (BE-JOB-19), start and duration (BE-JOB-20),
 * recruitment steps (BE-JOB-21), category and tags (BE-JOB-22),
 * own benefits (BE-JOB-23); the cover image is in {@link JobCoverIntegrationTest}. */
class JobExtrasIntegrationTest extends JobApiTest {

    private static final String ANALYZE = "/api/v1/ai/job-analysis/analyze";
    private static final String BY_BENEFIT = "/internal/v1/companies/by-benefit";

    @Autowired
    private EntityManagerFactory entityManagerFactory;

    private final UUID recruiterId = UUID.randomUUID();
    private final UUID companyId = UUID.randomUUID();
    private final UUID candidateId = UUID.randomUUID();

    @BeforeEach
    void recruiterHasACompany() {
        memberOfPremium(recruiterId, companyId, "Acme");
        BACKENDS.respond(ANALYZE, 200, "{}");
    }

    @Test
    void theFreePlanStopsAtThreePublishedOffers() throws Exception {
        memberOf(recruiterId, companyId, "Acme");
        for (int i = 0; i < 3; i++) {
            published("CDI", "");
        }
        publish("CDI", "").andExpect(status().isPaymentRequired());

        memberOfPremium(recruiterId, companyId, "Acme");
        publish("CDI", "").andExpect(status().isCreated());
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

    // --- start date and duration (BE-JOB-20)

    @Test
    void fixedTermOffersCarryAStartDateAndADuration() throws Exception {
        for (String contract : List.of("CDD", "STAGE", "ALTERNANCE")) {
            publish(contract, "\"startDate\": \"2027-02-01\", \"durationMonths\": 6")
                    .andExpect(status().isCreated())
                    .andExpect(jsonPath("$.startDate").value("2027-02-01"))
                    .andExpect(jsonPath("$.durationMonths").value(6));
        }
        publish("CDI", "\"startDate\": \"2027-02-01\"").andExpect(status().isCreated())
                .andExpect(jsonPath("$.durationMonths").value(nullValue()));
    }

    @Test
    void durationIsRefusedOnOpenEndedContractsAndOutOfRange() throws Exception {
        for (String contract : List.of("CDI", "FREELANCE")) {
            publish(contract, "\"durationMonths\": 6").andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.fieldErrors.durationMonths").isNotEmpty());
        }
        for (int months : new int[]{0, 61}) {
            publish("CDD", "\"durationMonths\": " + months).andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.fieldErrors.durationMonths").isNotEmpty());
        }
        publish("CDD", "\"startDate\": \"demain\"").andExpect(status().isBadRequest());
        assertThat(jobRepository.count()).isZero();
    }

    @Test
    void patchChecksTheDurationAgainstTheContractAfterThePatch() throws Exception {
        UUID id = published("CDD", "\"durationMonths\": 12");

        patchJob(id, "{\"contractType\": \"CDI\"}").andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.fieldErrors.durationMonths").isNotEmpty());
        patchJob(id, "{\"contractType\": \"CDI\", \"durationMonths\": null, \"startDate\": \"2027-03-01\"}")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.durationMonths").value(nullValue()))
                .andExpect(jsonPath("$.startDate").value("2027-03-01"));
        patchJob(id, "{\"durationMonths\": 3}").andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.fieldErrors.durationMonths").isNotEmpty());
        patchJob(id, "{\"contractType\": \"STAGE\", \"durationMonths\": 3, \"startDate\": null}")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.durationMonths").value(3))
                .andExpect(jsonPath("$.startDate").value(nullValue()));
    }

    // --- recruitment steps (BE-JOB-21)

    @Test
    void recruitmentStepsKeepTheirOrderAndGetADefaultStage() throws Exception {
        UUID id = published("CDI", """
                "recruitmentSteps": [{"name": " Étude du dossier ", "duration": "1 semaine"}, {"name": "Entretien RH", "duration": " "},
                                     {"name": "Test technique", "stage": "IN_REVIEW"}, {"name": "Entretien final"}, {"name": "Offre"}]""");

        detail(id).andExpect(jsonPath("$.recruitmentSteps[*].name",
                        contains("Étude du dossier", "Entretien RH", "Test technique", "Entretien final", "Offre")))
                .andExpect(jsonPath("$.recruitmentSteps[*].stage",
                        contains("IN_REVIEW", "INTERVIEW", "IN_REVIEW", "INTERVIEW", "ACCEPTED")))
                .andExpect(jsonPath("$.recruitmentSteps[0].duration").value("1 semaine"))
                .andExpect(jsonPath("$.recruitmentSteps[1].duration").value(nullValue()));

        // A single step is the first one, not the last.
        patchJob(id, "{\"recruitmentSteps\": [{\"name\": \"Entretien\"}]}").andExpect(status().isOk())
                .andExpect(jsonPath("$.recruitmentSteps[*].stage", contains("IN_REVIEW")));
        patchJob(id, "{\"recruitmentSteps\": [{\"name\": \"B\"}, {\"name\": \"A\"}]}").andExpect(status().isOk());
        detail(id).andExpect(jsonPath("$.recruitmentSteps[*].name", contains("B", "A")));
        patchJob(id, "{\"recruitmentSteps\": null}").andExpect(status().isOk())
                .andExpect(jsonPath("$.recruitmentSteps", empty()));
        assertThat(BACKENDS.awaitCallsTo(ANALYZE, 1)).hasSize(1);
    }

    @Test
    void invalidRecruitmentStepsGet400() throws Exception {
        publish("CDI", "\"recruitmentSteps\": [{\"name\": \" \"}, {\"name\": \"%s\", \"duration\": \"%s\"}, null]"
                .formatted("n".repeat(81), "d".repeat(61)))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.fieldErrors['recruitmentSteps[0].name']").isNotEmpty())
                .andExpect(jsonPath("$.fieldErrors['recruitmentSteps[1].name']").isNotEmpty())
                .andExpect(jsonPath("$.fieldErrors['recruitmentSteps[1].duration']").isNotEmpty())
                .andExpect(jsonPath("$.fieldErrors['recruitmentSteps[2]']").isNotEmpty());
        publish("CDI", "\"recruitmentSteps\": [" + "{\"name\": \"Étape\"},".repeat(6) + "{\"name\": \"Étape\"}]")
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.fieldErrors.recruitmentSteps").isNotEmpty());
        publish("CDI", "\"recruitmentSteps\": [{\"name\": \"Refus\", \"stage\": \"REJECTED\"}]")
                .andExpect(status().isBadRequest());
        assertThat(jobRepository.count()).isZero();
    }

    // --- category and tags (BE-JOB-22)

    @Test
    void tagsAreTrimmedAndUniqueIgnoringCase() throws Exception {
        UUID id = published("CDI", "\"category\": \"DATA\", \"tags\": [\" Big Data \", \"big data\", \"ETL\", \"etl\", \"SQL\", \"Cloud\", \"IA\"]");

        detail(id).andExpect(jsonPath("$.category").value("DATA"))
                .andExpect(jsonPath("$.tags", contains("Big Data", "ETL", "SQL", "Cloud", "IA")));
        patchJob(id, "{\"category\": \"IT\", \"tags\": [\"Java\", \"JAVA \"]}").andExpect(status().isOk())
                .andExpect(jsonPath("$.category").value("IT"))
                .andExpect(jsonPath("$.tags", contains("Java")));
        patchJob(id, "{\"category\": null, \"tags\": null}").andExpect(status().isOk())
                .andExpect(jsonPath("$.category").value(nullValue()))
                .andExpect(jsonPath("$.tags", empty()));
    }

    @Test
    void invalidCategoryAndTagsGet400() throws Exception {
        publish("CDI", "\"category\": \"MAGIE\"").andExpect(status().isBadRequest());
        publish("CDI", "\"tags\": [\"ok\", \" \", \"%s\"]".formatted("t".repeat(31))).andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.fieldErrors['tags[1]']").isNotEmpty())
                .andExpect(jsonPath("$.fieldErrors['tags[2]']").isNotEmpty());
        publish("CDI", "\"tags\": [\"1\", \"2\", \"3\", \"4\", \"5\", \"6\"]").andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.fieldErrors.tags").isNotEmpty());
        assertThat(jobRepository.count()).isZero();

        UUID id = published("CDI", "");
        patchJob(id, "{\"tags\": [null]}").andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.fieldErrors['tags[0]']").isNotEmpty());
    }

    @Test
    void searchFiltersOnCategoryAndTagIgnoringCaseAndCombines() throws Exception {
        UUID it = published("CDI", "\"category\": \"IT\", \"tags\": [\"Télétravail\", \"Java\"]");
        UUID data = published("CDI", "\"category\": \"DATA\", \"tags\": [\"java\"]");
        published("CDI", "");

        assertSearchFinds("category", "it", it);
        assertSearchFinds("category", "inconnue");
        assertSearchFinds("tag", "JAVA", it, data);
        assertSearchFinds("tag", "TÉLÉTRAVAIL", it);
        assertSearchFinds("tag", "jav");
        mockMvc.perform(get("/api/v1/jobs").param("tag", "java").param("category", "DATA").param("contractType", "CDI")
                        .with(as(candidateId, "CANDIDATE")))
                .andExpect(jsonPath("$.content[*].id", contains(data.toString())))
                .andExpect(jsonPath("$.content[0].tags", contains("java")));
    }

    // --- own benefits (BE-JOB-23)

    @Test
    void benefitsAreCleanedAndValidated() throws Exception {
        UUID id = published("CDI", "\"benefits\": [\" Mutuelle \", \"mutuelle\", \"Télétravail\"]");
        detail(id).andExpect(jsonPath("$.benefits", contains("Mutuelle", "Télétravail")));
        patchJob(id, "{\"benefits\": []}").andExpect(status().isOk()).andExpect(jsonPath("$.benefits", empty()));

        patchJob(id, "{\"benefits\": [\"%s\", \"\"]}".formatted("b".repeat(61))).andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.fieldErrors['benefits[0]']").isNotEmpty())
                .andExpect(jsonPath("$.fieldErrors['benefits[1]']").isNotEmpty());
        publish("CDI", "\"benefits\": [" + IntStream.rangeClosed(1, 21).mapToObj(i -> "\"a" + i + "\"")
                .collect(Collectors.joining(",")) + "]").andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.fieldErrors.benefits").isNotEmpty());
    }

    @Test
    void benefitFilterFallsBackOnTheCompanyOnlyForOffersWithoutBenefits() throws Exception {
        UUID own = published("CDI", "\"benefits\": [\"Prime & bonus\"]");
        UUID inherited = published("CDI", "");
        published("CDI", "\"benefits\": [\"Crèche\"]");
        Job elsewhere = saveJob(UUID.randomUUID(), "Autre entreprise", JobStatus.PUBLISHED);
        BACKENDS.respond(BY_BENEFIT, 200, "[\"" + companyId + "\"]");

        assertSearchFinds("benefit", "PRIME & BONUS", own, inherited);
        assertThat(BACKENDS.callsTo(BY_BENEFIT)).singleElement().satisfies(call -> {
            assertThat(call.query()).isEqualTo("benefit=PRIME & BONUS");
            assertThat(call.role()).isEqualTo("SERVICE");
        });
        mockMvc.perform(get("/api/v1/jobs").param("benefit", "Prime & bonus").param("companyId", elsewhere.getCompanyId().toString())
                        .with(as(candidateId, "CANDIDATE")))
                .andExpect(status().isOk()).andExpect(jsonPath("$.totalElements").value(0));
    }

    @Test
    void benefitFilterOnlyUsesOwnBenefitsWithoutUserService() throws Exception {
        UUID own = published("CDI", "\"benefits\": [\"Mutuelle\"]");
        published("CDI", "");
        BACKENDS.respond(BY_BENEFIT, 503, "");

        assertSearchFinds("benefit", "mutuelle", own);
    }

    @Test
    void userServiceIsNotAskedWithoutTheBenefitFilter() throws Exception {
        assertSearchFinds("tag", "java");
        assertThat(BACKENDS.callsTo(BY_BENEFIT)).isEmpty();
    }

    // --- lists

    @Test
    void theNumberOfQueriesDoesNotGrowWithTheListAndCoversAreNotLoaded() throws Exception {
        String extras = """
                "requiredLanguages": [{"language": "Anglais", "minLevel": "B2"}], "tags": ["Java"], "benefits": ["Mutuelle"],
                "recruitmentSteps": [{"name": "Entretien"}]""";
        for (int i = 0; i < 2; i++) {
            published("CDI", extras);
        }
        long few = statementsToList(2);
        for (int i = 0; i < 10; i++) {
            published("CDI", extras);
        }

        assertThat(statementsToList(12)).isEqualTo(few);
        assertThat(statistics().getEntityStatistics(JobCover.class.getName()).getLoadCount()).isZero();
    }

    private Statistics statistics() {
        return entityManagerFactory.unwrap(SessionFactory.class).getStatistics();
    }

    /** The lowest of a few runs: the background jobs share the statistics and may add their own queries. */
    private long statementsToList(int expected) throws Exception {
        long lowest = Long.MAX_VALUE;
        for (int i = 0; i < 5; i++) {
            lowest = Math.min(lowest, countStatementsToList(expected));
        }
        return lowest;
    }

    private long countStatementsToList(int expected) throws Exception {
        statistics().setStatisticsEnabled(true);
        statistics().clear();
        // Several pages exist in neither case, so both runs issue the same count query (none).
        mockMvc.perform(get("/api/v1/jobs").param("size", "50").with(as(candidateId, "CANDIDATE")))
                .andExpect(status().isOk()).andExpect(jsonPath("$.content.length()").value(expected));
        return statistics().getPrepareStatementCount();
    }

    @Test
    void offersCreatedBeforeTheFeatureStayReadableAndEditable() throws Exception {
        Job legacy = saveJob(companyId, "Ancienne offre", JobStatus.PUBLISHED);

        detail(legacy.getId()).andExpect(jsonPath("$.requiredLanguages", empty()))
                .andExpect(jsonPath("$.recruitmentSteps", empty()))
                .andExpect(jsonPath("$.category").value(nullValue()))
                .andExpect(jsonPath("$.tags", empty()))
                .andExpect(jsonPath("$.benefits", empty()))
                .andExpect(jsonPath("$.coverUrl").value(nullValue()))
                .andExpect(jsonPath("$.minEducation").value(nullValue()));
        patchJob(legacy.getId(), "{\"location\": \"Sfax\"}").andExpect(status().isOk());
    }

    @Test
    void duplicateCopiesTheEnrichedFields() throws Exception {
        UUID source = published("STAGE", """
                "requiredLanguages": [{"language": "Anglais", "minLevel": "B2"}], "minEducation": "BAC_5",
                "startDate": "2027-02-01", "durationMonths": 6,
                "recruitmentSteps": [{"name": "Tri des CV"}, {"name": "Décision", "duration": "2 jours"}],
                "category": "IT", "tags": ["Spring", "Cloud"],
                "benefits": ["Mutuelle"]""");

        duplicate(source).andExpect(jsonPath("$.requiredLanguages[0].language").value("Anglais"))
                .andExpect(jsonPath("$.minEducation").value("BAC_5"))
                .andExpect(jsonPath("$.startDate").value("2027-02-01"))
                .andExpect(jsonPath("$.durationMonths").value(6))
                .andExpect(jsonPath("$.recruitmentSteps[*].name", contains("Tri des CV", "Décision")))
                .andExpect(jsonPath("$.recruitmentSteps[*].stage", contains("IN_REVIEW", "ACCEPTED")))
                .andExpect(jsonPath("$.category").value("IT"))
                .andExpect(jsonPath("$.tags", contains("Spring", "Cloud")))
                .andExpect(jsonPath("$.benefits", contains("Mutuelle")))
                .andExpect(jsonPath("$.coverUrl").value(nullValue()));
    }
}
