package com.smartrecruit.job.search;

import com.smartrecruit.job.model.Job;
import com.smartrecruit.job.model.JobStatus;
import com.smartrecruit.job.support.FakeBackends.Call;
import com.smartrecruit.job.support.JobApiTest;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.test.web.servlet.ResultActions;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** BE-OPS-15 with a scripted OpenSearch; the relevance itself is checked on a real one by backend/e2e. */
class SearchIntegrationTest extends JobApiTest {

    private final UUID company = UUID.randomUUID();

    @Autowired
    private SearchIndex index;

    @Autowired
    private SearchIndexer indexer;

    private String path;

    @DynamicPropertySource
    static void searchInTheFakeBackend(DynamicPropertyRegistry registry) {
        registry.add("search.url", BACKENDS::uri);
        registry.add("search.username", () -> "search");
        registry.add("search.password", () -> "secret");
    }

    @BeforeEach
    void setUp() {
        path = "/" + ReflectionTestUtils.getField(index, "index");
        ReflectionTestUtils.setField(index, "pausedUntil", Instant.MIN);
        finishBackgroundTasks();
        BACKENDS.reset();
        BACKENDS.respond(path + "/_bulk", 200, "{\"items\": []}");
    }

    private void indexAnswers(Job... jobs) {
        List<String> hits = java.util.Arrays.stream(jobs)
                .map(job -> "{\"_id\": \"%s\", \"_source\": {\"updatedAt\": %d}}".formatted(job.getId(), job.getUpdatedAt().toEpochMilli())).toList();
        BACKENDS.respond(path + "/_search", 200, "{\"hits\": {\"hits\": [" + String.join(",", hits) + "]}}");
    }

    private ResultActions candidateGet(String url) throws Exception {
        return mockMvc.perform(get(url).with(as(UUID.randomUUID(), "CANDIDATE"))).andExpect(status().isOk());
    }

    private String indexed() {
        finishBackgroundTasks();
        return String.join("\n", BACKENDS.callsTo(path + "/_bulk").stream().map(Call::body).toList());
    }

    @Test
    void theOrderOfTheIndexIsKeptAndTheDatabaseDecidesWhatIsVisible() throws Exception {
        Job second = saveJob(company, "Lead développeur", JobStatus.PUBLISHED);
        Job first = saveJob(company, "Développeur Java", JobStatus.PUBLISHED);
        Job closed = saveJob(company, "Développeur clos", JobStatus.CLOSED);
        Job notYetIndexed = saveJob(company, "Le devlopeur tout neuf", JobStatus.PUBLISHED);
        indexAnswers(first, closed, second);

        candidateGet("/api/v1/jobs?keyword=devlopeur")
                .andExpect(jsonPath("$.totalElements").value(3))
                .andExpect(jsonPath("$.content[0].id").value(first.getId().toString()))
                .andExpect(jsonPath("$.content[1].id").value(second.getId().toString()))
                .andExpect(jsonPath("$.content[2].id").value(notYetIndexed.getId().toString()));
        candidateGet("/api/v1/jobs?keyword=devlopeur&page=1&size=2")
                .andExpect(jsonPath("$.totalPages").value(2))
                .andExpect(jsonPath("$.content.length()").value(1));
        candidateGet("/api/v1/jobs?keyword=devlopeur&page=5").andExpect(jsonPath("$.content.length()").value(0));
    }

    @Test
    void anOutageFallsBackToTheDatabaseAndIsNotTriedAgainAtOnce() throws Exception {
        saveJob(company, "Développeur Java", JobStatus.PUBLISHED);
        BACKENDS.respond(path + "/_search", 503, "");
        candidateGet("/api/v1/jobs?keyword=java").andExpect(jsonPath("$.totalElements").value(1));
        candidateGet("/api/v1/jobs?keyword=java").andExpect(jsonPath("$.totalElements").value(1));
        assertThat(BACKENDS.callsTo(path + "/_search")).hasSize(1);
    }

    @Test
    void facetsCountTheOffersOfTheSearchLeavingOutTheirOwnFilter() throws Exception {
        Job tunis = saveJob(company, "Développeur Java", JobStatus.PUBLISHED);
        Job sfax = saveJob(company, "Développeur Go", JobStatus.PUBLISHED);
        sfax.setLocation("Sfax");
        jobRepository.save(sfax);
        saveJob(company, "Jardinier", JobStatus.PUBLISHED);
        indexAnswers(tunis, sfax);
        candidateGet("/api/v1/jobs/facets?keyword=devlopeur&location=Sfax")
                .andExpect(jsonPath("$.locations.length()").value(2))
                .andExpect(jsonPath("$.locations[0].value").value("Sfax"))
                .andExpect(jsonPath("$.locations[0].count").value(1))
                .andExpect(jsonPath("$.contractTypes[0].value").value("CDI"))
                .andExpect(jsonPath("$.contractTypes[0].count").value(1))
                .andExpect(jsonPath("$.experienceLevels[0].value").value("SENIOR"));
        candidateGet("/api/v1/jobs/facets").andExpect(jsonPath("$.locations[0].value").value("Tunis"))
                .andExpect(jsonPath("$.locations[0].count").value(2));
        UUID recruiter = UUID.randomUUID(); // without company
        mockMvc.perform(get("/api/v1/jobs/facets?companyId=me").with(as(recruiter, "RECRUITER")))
                .andExpect(jsonPath("$.locations.length()").value(0));
    }

    @Test
    void publishingIndexesAndClosingRemoves() {
        Job job = saveJob(company, "Développeur Java", JobStatus.PUBLISHED);
        assertThat(indexed()).contains("\"index\"", job.getId().toString(), "Développeur Java", "external_gte");

        job.setStatus(JobStatus.CLOSED);
        jobRepository.save(job);
        assertThat(indexed()).contains("\"delete\"");
    }

    @Test
    void theComparisonCatchesUp() {
        Job missing = saveJob(company, "Absente de l'index", JobStatus.PUBLISHED);
        Job upToDate = saveJob(company, "À jour", JobStatus.PUBLISHED);
        Job closed = saveJob(company, "Close", JobStatus.CLOSED);
        finishBackgroundTasks();
        BACKENDS.reset();
        BACKENDS.respond(path + "/_refresh", 200, "{}");
        BACKENDS.respond(path + "/_bulk", 200, "{\"items\": [{\"index\": {\"_id\": \"a\", \"status\": 400, \"error\": {\"reason\": \"refus\"}}}, {\"delete\": {\"status\": 409, \"error\": {}}}]}");
        indexAnswers(upToDate, closed);
        indexer.synchronize();
        assertThat(BACKENDS.callsTo(path + "/_bulk")).singleElement().satisfies(call ->
                assertThat(call.body()).contains(missing.getId().toString(), closed.getId().toString()).doesNotContain(upToDate.getId().toString()));
    }

    @Test
    void aMissingIndexIsCreatedAndFilled() {
        Job job = saveJob(company, "Développeur Java", JobStatus.PUBLISHED);
        finishBackgroundTasks();
        BACKENDS.reset();
        BACKENDS.respond(path + "/_refresh", 404, "");
        BACKENDS.respond(path, 200, "{}");
        BACKENDS.respond(path + "/_bulk", 200, "{\"items\": []}");
        indexer.synchronize();
        assertThat(BACKENDS.callsTo(path)).singleElement().satisfies(call -> assertThat(call.body()).contains("job_synonyms"));
        assertThat(indexed()).contains(job.getId().toString());
    }

    @Test
    void anOutageDuringAnUpdateIsLeftToTheNextComparison() {
        BACKENDS.respond(path + "/_refresh", 503, "");
        indexer.synchronize();
        assertThat(BACKENDS.callsTo(path + "/_bulk")).isEmpty();
    }
}
