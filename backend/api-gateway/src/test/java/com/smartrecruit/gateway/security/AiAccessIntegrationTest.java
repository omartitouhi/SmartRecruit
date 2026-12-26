package com.smartrecruit.gateway.security;

import com.sun.net.httpserver.HttpServer;
import io.jsonwebtoken.Jwts;
import io.jsonwebtoken.security.Keys;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;

import java.io.IOException;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.Date;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Authorization of {@code /api/v1/ai/**} at the gateway: deny by default, candidates only reach their own data.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class AiAccessIntegrationTest {

    private static final HttpServer DOWNSTREAM;
    private static final AtomicInteger HITS = new AtomicInteger();
    private static final AtomicReference<String> LAST_BODY = new AtomicReference<>();
    private static final Map<String, String> LAST_HEADERS = new ConcurrentHashMap<>();

    static {
        try {
            DOWNSTREAM = HttpServer.create(new InetSocketAddress("localhost", 0), 0);
        } catch (IOException e) {
            throw new IllegalStateException(e);
        }
        DOWNSTREAM.createContext("/", exchange -> {
            HITS.incrementAndGet();
            LAST_HEADERS.clear();
            exchange.getRequestHeaders().forEach((name, values) -> LAST_HEADERS.put(name.toLowerCase(), values.getFirst()));
            LAST_BODY.set(new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8));
            byte[] body = "downstream-ok".getBytes(StandardCharsets.UTF_8);
            exchange.sendResponseHeaders(200, body.length);
            try (OutputStream out = exchange.getResponseBody()) {
                out.write(body);
            }
        });
        DOWNSTREAM.start();
    }

    @DynamicPropertySource
    static void routeEverythingToDownstream(DynamicPropertyRegistry registry) {
        String uri = "http://localhost:" + DOWNSTREAM.getAddress().getPort();
        for (String service : List.of("auth-service", "user-service", "job-service", "application-service",
                "dashboard-service", "ai-service")) {
            registry.add("services." + service + ".uri", () -> uri);
        }
    }

    @AfterAll
    static void stopDownstream() {
        DOWNSTREAM.stop(0);
    }

    @LocalServerPort
    private int port;

    @Value("${security.jwt.secret}")
    private String jwtSecret;

    private final HttpClient client = HttpClient.newHttpClient();

    private final UUID candidate = UUID.randomUUID();
    private final UUID otherCandidate = UUID.randomUUID();
    private final UUID jobId = UUID.randomUUID();

    @BeforeEach
    void reset() {
        HITS.set(0);
        LAST_BODY.set(null);
        LAST_HEADERS.clear();
    }

    private String bearer(UUID userId, String role) {
        return "Bearer " + Jwts.builder()
                .subject(userId.toString())
                .claim("role", role)
                .expiration(Date.from(Instant.now().plusSeconds(3600)))
                .signWith(Keys.hmacShaKeyFor(jwtSecret.getBytes(StandardCharsets.UTF_8)))
                .compact();
    }

    private HttpResponse<String> call(String method, String path, String authorization, String body) throws Exception {
        HttpRequest.Builder builder = HttpRequest.newBuilder(URI.create("http://localhost:" + port + path))
                .method(method, body == null ? HttpRequest.BodyPublishers.noBody()
                        : HttpRequest.BodyPublishers.ofString(body));
        if (authorization != null) {
            builder.header("Authorization", authorization);
        }
        if (body != null) {
            builder.header("Content-Type", "application/json");
        }
        return client.send(builder.build(), HttpResponse.BodyHandlers.ofString());
    }

    private String skillGap(UUID candidateId) {
        return "/api/v1/ai/skill-gap/candidates/" + candidateId + "/jobs/" + jobId;
    }

    private String score(UUID cvId) {
        return "{\"cvId\": \"" + cvId + "\", \"jobId\": \"" + jobId + "\"}";
    }

    /** AI-IMPORT-01: imported CVs are for recruiters; ai-service checks their company. */
    @Test
    void importedCvsAreForRecruiters() throws Exception {
        String one = "/api/v1/ai/cv-imports/" + jobId;
        for (List<String> route : List.of(List.of("GET", "/api/v1/ai/cv-imports?jobId=" + jobId), List.of("POST", "/api/v1/ai/cv-imports"),
                List.of("PUT", one), List.of("DELETE", one))) {
            assertThat(call(route.get(0), route.get(1), bearer(candidate, "RECRUITER"), "{}").statusCode()).isEqualTo(200);
            assertThat(call(route.get(0), route.get(1), bearer(candidate, "CANDIDATE"), "{}").statusCode()).isEqualTo(403);
            assertThat(call(route.get(0), route.get(1), bearer(candidate, "ADMIN"), "{}").statusCode()).isEqualTo(403);
        }
        assertThat(call("GET", one, bearer(candidate, "RECRUITER"), null).statusCode()).isEqualTo(403);
    }

    /** AI-INT-05: only application-service, which checks who answers and for which company, asks the AI. */
    @Test
    void theFirstInterviewOfACompanyIsNotReachableFromOutside() throws Exception {
        for (String role : List.of("CANDIDATE", "RECRUITER", "ADMIN")) {
            for (String path : List.of("follow-up", "notes")) {
                assertThat(call("POST", "/api/v1/ai/interview/first/" + path, bearer(candidate, role), "{}").statusCode()).isEqualTo(403);
            }
        }
        assertThat(HITS.get()).isZero();
    }

    @Test
    void videoPracticeIsForCandidatesOnly() throws Exception {
        String base = "/api/v1/ai/interview/practice/video";
        assertThat(call("GET", base + "/status", bearer(candidate, "CANDIDATE"), null).statusCode()).isEqualTo(200);
        assertThat(call("POST", base + "/answer", bearer(candidate, "CANDIDATE"), "{}").statusCode()).isEqualTo(200);
        assertThat(call("POST", base + "/transcribe", bearer(candidate, "CANDIDATE"), "RIFF").statusCode()).isEqualTo(200);
        assertThat(LAST_HEADERS.get("x-auth-user-id")).isEqualTo(candidate.toString());
        HITS.set(0);
        for (String role : List.of("RECRUITER", "ADMIN")) {
            assertThat(call("GET", base + "/status", bearer(otherCandidate, role), null).statusCode()).isEqualTo(403);
            assertThat(call("POST", base + "/answer", bearer(otherCandidate, role), "{}").statusCode()).isEqualTo(403);
        }
        assertThat(HITS.get()).isZero();
    }

    @Test
    void practiceReportsAreForCandidatesOnly() throws Exception {
        String reports = "/api/v1/ai/interview/practice/reports";
        String one = reports + "/" + UUID.randomUUID();
        String[][] requests = {{"POST", "/api/v1/ai/interview/practice/next"}, {"POST", "/api/v1/ai/external-jobs/read"},
                {"POST", "/api/v1/ai/external-jobs/" + UUID.randomUUID() + "/match"},
                {"POST", "/api/v1/ai/external-jobs/" + UUID.randomUUID() + "/cover-letter"}, {"POST", "/api/v1/ai/external-jobs/" + UUID.randomUUID() + "/message"},
                {"GET", "/api/v1/ai/career-path"}, {"GET", "/api/v1/ai/career-path/targets"}, {"PUT", "/api/v1/ai/career-path"},
                {"PUT", "/api/v1/ai/career-path/steps"}, {"DELETE", "/api/v1/ai/career-path"},
                {"POST", reports}, {"GET", reports}, {"GET", one}, {"DELETE", one}};
        for (String[] request : requests) {
            String body = "POST".equals(request[0]) || "PUT".equals(request[0]) ? "{}" : null;
            assertThat(call(request[0], request[1], bearer(candidate, "CANDIDATE"), body).statusCode()).isEqualTo(200);
            assertThat(LAST_HEADERS.get("x-auth-user-id")).isEqualTo(candidate.toString());
            for (String role : List.of("RECRUITER", "ADMIN")) {
                assertThat(call(request[0], request[1], bearer(otherCandidate, role), body).statusCode()).isEqualTo(403);
            }
        }
        assertThat(call("DELETE", reports, bearer(candidate, "CANDIDATE"), null).statusCode()).isEqualTo(403);
        assertThat(HITS.get()).isEqualTo(requests.length);
    }

    @Test
    void candidateReadsOwnSkillGap() throws Exception {
        HttpResponse<String> response = call("GET", skillGap(candidate), bearer(candidate, "CANDIDATE"), null);

        assertThat(response.statusCode()).isEqualTo(200);
        assertThat(HITS.get()).isEqualTo(1);
    }

    @Test
    void candidateCannotReadAnotherCandidatesData() throws Exception {
        String token = bearer(candidate, "CANDIDATE");
        List<String> paths = List.of(
                skillGap(otherCandidate),
                "/api/v1/ai/recommendation/candidates/" + otherCandidate + "/jobs",
                "/api/v1/ai/cv-parsing/candidates/" + otherCandidate);

        for (String path : paths) {
            HttpResponse<String> response = call("GET", path, token, null);
            assertThat(response.statusCode()).isEqualTo(403);
            assertThat(response.body()).contains("appartiennent à un autre candidat");
        }
        assertThat(HITS.get()).isZero();
    }

    @Test
    void candidateReadsOwnRecommendationsAndParsedCvIgnoringUuidCase() throws Exception {
        String token = bearer(candidate, "CANDIDATE");

        assertThat(call("GET", "/api/v1/ai/recommendation/candidates/" + candidate + "/jobs", token, null)
                .statusCode()).isEqualTo(200);
        assertThat(call("GET", "/api/v1/ai/cv-parsing/candidates/" + candidate.toString().toUpperCase(), token, null)
                .statusCode()).isEqualTo(200);
    }

    @Test
    void recruiterReadsAnyCandidatesSkillGap() throws Exception {
        HttpResponse<String> response = call("GET", skillGap(otherCandidate), bearer(UUID.randomUUID(), "RECRUITER"), null);

        assertThat(response.statusCode()).isEqualTo(200);
        assertThat(HITS.get()).isEqualTo(1);
    }

    @Test
    void candidateScoresOwnCvAndDownstreamReceivesTheOriginalBodyAndIdentity() throws Exception {
        String body = score(candidate);

        HttpResponse<String> response = call("POST", "/api/v1/ai/matching/score", bearer(candidate, "CANDIDATE"), body);

        assertThat(response.statusCode()).isEqualTo(200);
        assertThat(LAST_BODY.get()).isEqualTo(body);
        assertThat(LAST_HEADERS.get("x-auth-user-id")).isEqualTo(candidate.toString());
        assertThat(LAST_HEADERS.get("x-auth-user-role")).isEqualTo("CANDIDATE");
        assertThat(LAST_HEADERS).containsKeys("x-auth-timestamp", "x-auth-signature");
    }

    @Test
    void recruiterScoresAnyCv() throws Exception {
        String body = score(otherCandidate);

        HttpResponse<String> response = call("POST", "/api/v1/ai/matching/score", bearer(UUID.randomUUID(), "RECRUITER"), body);

        assertThat(response.statusCode()).isEqualTo(200);
        assertThat(LAST_BODY.get()).isEqualTo(body);
    }

    @Test
    void candidateCannotScoreAnotherCandidatesCv() throws Exception {
        HttpResponse<String> response = call("POST", "/api/v1/ai/matching/score", bearer(candidate, "CANDIDATE"),
                score(otherCandidate));

        assertThat(response.statusCode()).isEqualTo(403);
        assertThat(HITS.get()).isZero();
    }

    @Test
    void candidateScoreWithInvalidOrMissingBodyIsBadRequest() throws Exception {
        String token = bearer(candidate, "CANDIDATE");
        List<String> bodies = List.of("not json", "{}", "{\"jobId\": \"" + jobId + "\"}", "{\"cvId\": \"nope\"}",
                "{\"cvId\": 42}", "[]");

        for (String body : bodies) {
            HttpResponse<String> response = call("POST", "/api/v1/ai/matching/score", token, body);
            assertThat(response.statusCode()).as(body).isEqualTo(400);
            assertThat(response.body()).contains("identifiant du candidat manquant");
        }
        assertThat(call("POST", "/api/v1/ai/matching/score", token, null).statusCode()).isEqualTo(400);
        assertThat(HITS.get()).isZero();
    }

    @Test
    void oversizedScoreBodyIsBadRequest() throws Exception {
        String body = "{\"cvId\": \"" + candidate + "\", \"pad\": \"" + "x".repeat(5000) + "\"}";

        HttpResponse<String> response = call("POST", "/api/v1/ai/matching/score", bearer(candidate, "CANDIDATE"), body);

        assertThat(response.statusCode()).isEqualTo(400);
        assertThat(response.body()).contains("trop volumineux");
        assertThat(HITS.get()).isZero();
    }

    @Test
    void onlyRecruitersAskForInterviewQuestions() throws Exception {
        String body = "{\"candidateId\": \"" + otherCandidate + "\", \"jobId\": \"" + jobId + "\"}";

        HttpResponse<String> recruiter = call("POST", "/api/v1/ai/interview/questions", bearer(UUID.randomUUID(), "RECRUITER"), body);

        assertThat(recruiter.statusCode()).isEqualTo(200);
        assertThat(LAST_BODY.get()).isEqualTo(body);
        for (String token : List.of(bearer(candidate, "CANDIDATE"), bearer(UUID.randomUUID(), "ADMIN"))) {
            HttpResponse<String> response = call("POST", "/api/v1/ai/interview/questions", token, body);
            assertThat(response.statusCode()).isEqualTo(403);
            assertThat(response.body()).contains("réservé aux recruteurs");
        }
        assertThat(call("GET", "/api/v1/ai/interview/questions", bearer(UUID.randomUUID(), "RECRUITER"), null)
                .statusCode()).isEqualTo(403);
        assertThat(HITS.get()).isEqualTo(1);
    }

    /** AI-COPILOT-01: the copilot reads the platform as the recruiter, with the identity signed here. */
    @Test
    void theCopilotIsForRecruitersOnly() throws Exception {
        String recruiter = bearer(UUID.randomUUID(), "RECRUITER");
        assertThat(call("GET", "/api/v1/ai/copilot/status", recruiter, null).statusCode()).isEqualTo(200);
        assertThat(call("POST", "/api/v1/ai/copilot/chat", recruiter, "{\"message\": \"Bonjour\"}").statusCode()).isEqualTo(200);
        assertThat(LAST_HEADERS).containsKeys("x-auth-user-id", "x-auth-user-role", "x-auth-timestamp", "x-auth-signature");
        for (String role : List.of("CANDIDATE", "ADMIN")) {
            assertThat(call("GET", "/api/v1/ai/copilot/status", bearer(candidate, role), null).statusCode()).isEqualTo(403);
            assertThat(call("POST", "/api/v1/ai/copilot/chat", bearer(candidate, role), "{}").statusCode()).isEqualTo(403);
        }
        assertThat(call("POST", "/api/v1/ai/talent-search/rank", recruiter, "{}").statusCode()).isEqualTo(403);
        assertThat(HITS.get()).isEqualTo(2);
    }

    /** AI-USAGE-01. */
    @Test
    void theUsageOfTheLlmIsForAdminsOnly() throws Exception {
        assertThat(call("GET", "/api/v1/ai/usage", bearer(candidate, "ADMIN"), null).statusCode()).isEqualTo(200);
        for (String role : List.of("CANDIDATE", "RECRUITER")) {
            assertThat(call("GET", "/api/v1/ai/usage", bearer(candidate, role), null).statusCode()).isEqualTo(403);
        }
    }

    @Test
    void internalEndpointsAreForbiddenEvenForAdmin() throws Exception {
        List<String> tokens = List.of(bearer(candidate, "CANDIDATE"), bearer(UUID.randomUUID(), "ADMIN"));

        for (String token : tokens) {
            for (String[] request : new String[][]{
                    {"POST", "/api/v1/ai/cv-parsing/parse"},
                    {"POST", "/api/v1/ai/job-analysis/analyze"},
                    {"DELETE", "/api/v1/ai/candidates/" + candidate + "/data"},
                    {"DELETE", skillGap(candidate)},
                    {"GET", "/api/v1/ai/ping"}}) {
                HttpResponse<String> response = call(request[0], request[1], token,
                        "POST".equals(request[0]) ? "{}" : null);
                assertThat(response.statusCode()).as(request[0] + " " + request[1]).isEqualTo(403);
                assertThat(response.body()).contains("réservé aux services internes");
            }
        }
        assertThat(HITS.get()).isZero();
    }

    @Test
    void requestWithoutTokenIsUnauthorized() throws Exception {
        assertThat(call("GET", skillGap(candidate), null, null).statusCode()).isEqualTo(401);
        assertThat(call("POST", "/api/v1/ai/matching/score", null, score(candidate)).statusCode()).isEqualTo(401);
        assertThat(HITS.get()).isZero();
    }

    @Test
    void candidateAsksForACoverLetterForThemselvesOnly() throws Exception {
        String path = "/api/v1/ai/cover-letter";
        String own = "{\"candidateId\": \"" + candidate + "\", \"jobId\": \"" + jobId + "\"}";

        assertThat(call("POST", path, bearer(candidate, "CANDIDATE"), own).statusCode()).isEqualTo(200);
        assertThat(LAST_BODY.get()).isEqualTo(own);

        HttpResponse<String> other = call("POST", path, bearer(otherCandidate, "CANDIDATE"), own);
        assertThat(other.statusCode()).isEqualTo(403);
        assertThat(other.body()).contains("appartiennent à un autre candidat");
        // cvId is the field of the matching score, not of the letter
        assertThat(call("POST", path, bearer(candidate, "CANDIDATE"), score(candidate)).statusCode()).isEqualTo(400);
        for (String role : List.of("RECRUITER", "ADMIN")) {
            HttpResponse<String> refused = call("POST", path, bearer(candidate, role), own);
            assertThat(refused.statusCode()).as(role).isEqualTo(403);
            assertThat(refused.body()).contains("réservé aux candidats");
        }
        assertThat(HITS.get()).isEqualTo(1);
    }

    @Test
    void practiceAndAssistantAreForCandidatesOnly() throws Exception {
        List<String> paths = List.of("/api/v1/ai/interview/practice", "/api/v1/ai/interview/practice/feedback",
                "/api/v1/ai/assistant/chat");
        for (String path : paths) {
            assertThat(call("POST", path, bearer(candidate, "CANDIDATE"), "{}").statusCode()).as(path).isEqualTo(200);
            assertThat(LAST_HEADERS).containsEntry("x-auth-user-id", candidate.toString());
            for (String role : List.of("RECRUITER", "ADMIN")) {
                HttpResponse<String> refused = call("POST", path, bearer(UUID.randomUUID(), role), "{}");
                assertThat(refused.statusCode()).as(role + " " + path).isEqualTo(403);
                assertThat(refused.body()).contains("réservé aux candidats");
            }
        }
        assertThat(HITS.get()).isEqualTo(paths.size());
    }

    @Test
    void offerAssistantAndSummaryAreForRecruitersOnly() throws Exception {
        List<String> paths = List.of("/api/v1/ai/applications/summary", "/api/v1/ai/job-analysis/draft",
                "/api/v1/ai/job-analysis/bias", "/api/v1/ai/job-analysis/attractiveness");
        for (String path : paths) {
            assertThat(call("POST", path, bearer(UUID.randomUUID(), "RECRUITER"), "{}").statusCode()).as(path).isEqualTo(200);
            for (String role : List.of("CANDIDATE", "ADMIN")) {
                assertThat(call("POST", path, bearer(candidate, role), "{}").statusCode()).as(role + " " + path).isEqualTo(403);
            }
        }
        assertThat(HITS.get()).isEqualTo(paths.size());
    }

    @Test
    void everySignedInUserMayAskForASalaryEstimate() throws Exception {
        String path = "/api/v1/ai/salary/estimate";
        for (String role : List.of("CANDIDATE", "RECRUITER", "ADMIN")) {
            assertThat(call("POST", path, bearer(candidate, role), "{}").statusCode()).as(role).isEqualTo(200);
        }
        assertThat(call("POST", path, null, "{}").statusCode()).isEqualTo(401);
        assertThat(call("GET", path, bearer(candidate, "CANDIDATE"), null).statusCode()).isEqualTo(403);
        assertThat(HITS.get()).isEqualTo(3);
    }

    /** The router matches decoded segments: an encoded prefix must not slip past the filters, which compare the raw URI. */
    @Test
    void anEncodedPathCannotBypassTheAccessRules() throws Exception {
        String target = skillGap(otherCandidate).substring("/api/v1/ai".length());
        for (String prefix : List.of("/%61pi/v1/ai", "/api;x/v1/ai", "/api/%761/ai", "/api/v1/%61i", "/api/v1/ai;x", "/api/v1;x/ai",
                "//api/v1/ai", "/api//v1/ai", "/x/../api/v1/ai")) {
            for (String token : new String[]{null, bearer(candidate, "CANDIDATE")}) {
                HttpResponse<String> response = call("GET", prefix + target, token, null);
                assertThat(response.statusCode()).as(prefix).isBetween(400, 499);
            }
        }
        assertThat(HITS.get()).isZero();
    }
}
