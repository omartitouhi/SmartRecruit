package com.smartrecruit.user.controller;

import com.smartrecruit.user.model.CandidateProfile;
import com.smartrecruit.user.repository.CandidateProfileRepository;
import com.smartrecruit.user.security.InternalIdentityVerifier;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;

import java.io.IOException;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.UUID;

import static com.smartrecruit.user.support.GatewayIdentity.as;
import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.contains;
import static org.hamcrest.Matchers.empty;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** AI-SEARCH-01 — free-text talent search against a fake ai-service. */
@SpringBootTest
@AutoConfigureMockMvc
class CandidateMeaningSearchIntegrationTest {

    private static final HttpServer AI;
    private static volatile int code;
    private static volatile String body;
    private static volatile String asked;

    static {
        try {
            AI = HttpServer.create(new InetSocketAddress("localhost", 0), 0);
        } catch (IOException e) {
            throw new IllegalStateException(e);
        }
        AI.createContext("/api/v1/ai/talent-search/rank", CandidateMeaningSearchIntegrationTest::handle);
        AI.start();
    }

    private static void handle(HttpExchange exchange) throws IOException {
        try (exchange) {
            asked = exchange.getRequestHeaders().getFirst(InternalIdentityVerifier.USER_ROLE) + " "
                    + new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8);
            byte[] json = body.getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().add("Content-Type", "application/json");
            exchange.sendResponseHeaders(code, json.length);
            exchange.getResponseBody().write(json);
        }
    }

    @DynamicPropertySource
    static void pointToFakeAi(DynamicPropertyRegistry registry) {
        registry.add("gdpr.erasure.ai-service-uri", () -> "http://localhost:" + AI.getAddress().getPort());
    }

    @AfterAll
    static void stop() {
        AI.stop(0);
    }

    @Autowired
    private MockMvc mockMvc;
    @Autowired
    private InternalIdentityVerifier verifier;
    @Autowired
    private CandidateProfileRepository repository;

    @BeforeEach
    void reset() {
        repository.deleteAll();
        code = 200;
        body = "{\"engine\": \"words\", \"results\": []}";
        asked = null;
    }

    private UUID candidate(String firstName, String location, boolean searchable) throws Exception {
        UUID id = UUID.randomUUID();
        mockMvc.perform(put("/api/v1/users/candidates/me").with(as(verifier, id, "CANDIDATE")).contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"firstName": "%s", "lastName": "Test", "email": "%s@example.com", "location": "%s",
                                 "skills": ["Paie"], "experiences": [], "education": [], "languages": []}
                                """.formatted(firstName, firstName, location)))
                .andExpect(status().isCreated());
        CandidateProfile profile = repository.findById(id).orElseThrow();
        profile.setSearchable(searchable);
        repository.save(profile);
        return id;
    }

    private ResultActions search(String... params) throws Exception {
        var request = get("/api/v1/users/candidates/search").with(as(verifier, UUID.randomUUID(), "RECRUITER"));
        for (int i = 1; i < params.length; i += 2) {
            request.param(params[i - 1], params[i]);
        }
        return mockMvc.perform(request);
    }

    private static String ranked(UUID id, double score) {
        return "{\"candidateId\": \"%s\", \"score\": %s, \"reason\": \"Compétences : Paie\"}".formatted(id, score);
    }

    @Test
    void ranksOnlyTheCandidatesWhoOptedIn() throws Exception {
        UUID alice = candidate("Alice", "Tunis", true);
        UUID bilel = candidate("Bilel", "Sfax", true);
        UUID hidden = candidate("Chiraz", "Tunis", false);
        // An id that was not asked for is never shown, whatever ai-service answers.
        body = "{\"engine\": \"words\", \"results\": [" + ranked(bilel, 90) + "," + ranked(hidden, 80) + "," + ranked(alice, 60) + "]}";

        search("q", "  paie d'une PME ").andExpect(status().isOk())
                .andExpect(jsonPath("$.content[*].firstName", contains("Bilel", "Alice")))
                .andExpect(jsonPath("$.content[0].match.score").value(90.0))
                .andExpect(jsonPath("$.content[0].match.reason").value("Compétences : Paie"))
                .andExpect(jsonPath("$.totalElements").value(2));
        assertThat(asked).startsWith("SERVICE").contains("\"paie d'une PME\"", alice.toString()).doesNotContain(hidden.toString());

        search("q", "paie", "size", "1", "page", "1").andExpect(jsonPath("$.content[*].firstName", contains("Alice")))
                .andExpect(jsonPath("$.totalPages").value(2));
        search("q", "paie", "page", "9").andExpect(jsonPath("$.content", empty()));
        // The filters still apply.
        search("q", "paie", "location", "Sfax").andExpect(jsonPath("$.content[*].firstName", contains("Bilel")));
        search("location", "Sfax").andExpect(jsonPath("$.content[0].match").isEmpty());
    }

    @Test
    void tellsWhenTheSearchCannotAnswer() throws Exception {
        search("q", "paie").andExpect(status().isOk()).andExpect(jsonPath("$.content", empty()));
        assertThat(asked).isNull();
        candidate("Alice", "Tunis", true);
        search("q", "p").andExpect(status().isBadRequest());
        search("q", "p".repeat(301)).andExpect(status().isBadRequest());
        body = "{}";
        search("q", "paie").andExpect(status().isOk()).andExpect(jsonPath("$.content", empty()));
        code = 500;
        search("q", "paie").andExpect(status().isServiceUnavailable());
    }
}
