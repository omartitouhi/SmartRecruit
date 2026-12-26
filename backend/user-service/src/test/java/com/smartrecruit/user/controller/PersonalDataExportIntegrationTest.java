package com.smartrecruit.user.controller;

import com.smartrecruit.user.security.InternalIdentityVerifier;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;

import java.io.IOException;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CopyOnWriteArrayList;

import static com.smartrecruit.user.controller.CandidateProfileCreateIntegrationTest.FULL_PROFILE;
import static com.smartrecruit.user.support.GatewayIdentity.as;
import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.not;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * BE-USER-05 — GET /api/v1/users/candidates/me/export. A JDK HTTP server plays auth-service, ai-service,
 * job-service, application-service and dashboard-service (audit).
 */
@SpringBootTest
@AutoConfigureMockMvc
class PersonalDataExportIntegrationTest {

    private static final byte[] PDF = "%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF".getBytes(StandardCharsets.US_ASCII);

    record Call(String method, String path, String role, String body) {
    }

    private static final HttpServer SERVICES;
    private static final List<Call> CALLS = new CopyOnWriteArrayList<>();
    /** Path prefix → status; prefixes absent here answer with the body of {@link #BODIES}. */
    private static final Map<String, Integer> FAILING = new ConcurrentHashMap<>();
    private static final Map<String, String> BODIES = new ConcurrentHashMap<>();

    static {
        try {
            SERVICES = HttpServer.create(new InetSocketAddress("localhost", 0), 0);
        } catch (IOException e) {
            throw new IllegalStateException(e);
        }
        SERVICES.createContext("/", PersonalDataExportIntegrationTest::handle);
        SERVICES.start();
    }

    private static void handle(HttpExchange exchange) throws IOException {
        try (exchange) {
            String path = exchange.getRequestURI().getPath();
            CALLS.add(new Call(exchange.getRequestMethod(), path,
                    exchange.getRequestHeaders().getFirst(InternalIdentityVerifier.USER_ROLE),
                    new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8)));
            Integer failure = FAILING.entrySet().stream().filter(e -> path.startsWith(e.getKey()))
                    .map(Map.Entry::getValue).findFirst().orElse(null);
            if (failure != null) {
                exchange.sendResponseHeaders(failure, -1);
                return;
            }
            String body = BODIES.entrySet().stream().filter(e -> path.startsWith(e.getKey()))
                    .map(Map.Entry::getValue).findFirst().orElse(null);
            if (body == null) {
                exchange.sendResponseHeaders(201, -1);
                return;
            }
            byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().add("Content-Type", "application/json");
            exchange.sendResponseHeaders(200, bytes.length);
            exchange.getResponseBody().write(bytes);
        }
    }

    @DynamicPropertySource
    static void pointToFakeServices(DynamicPropertyRegistry registry) {
        String uri = "http://localhost:" + SERVICES.getAddress().getPort();
        registry.add("gdpr.erasure.auth-service-uri", () -> uri);
        registry.add("gdpr.erasure.ai-service-uri", () -> uri);
        registry.add("gdpr.erasure.job-service-uri", () -> uri);
        registry.add("gdpr.erasure.application-service-uri", () -> uri);
        registry.add("gdpr.erasure.dashboard-service-uri", () -> uri);
        registry.add("services.dashboard-service-uri", () -> uri);
    }

    @AfterAll
    static void stop() {
        SERVICES.stop(0);
    }

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private InternalIdentityVerifier verifier;

    private final UUID candidateId = UUID.randomUUID();

    /** Audits are sent asynchronously: one of the previous test may arrive late and must not count here. */
    private List<Call> calls() {
        return CALLS.stream().filter(call -> !call.path().equals("/internal/v1/audit-events")
                || call.body().contains(candidateId.toString())).toList();
    }

    @BeforeEach
    void setUp() {
        CALLS.clear();
        FAILING.clear();
        BODIES.clear();
        BODIES.put("/internal/v1/accounts/", """
                {"id": "%s", "email": "alice@example.com", "role": "CANDIDATE", "status": "ACTIVE",
                 "emailVerified": true, "createdAt": "2026-09-01T08:00:00Z", "updatedAt": "2026-09-02T08:00:00Z"}
                """.formatted(candidateId));
        BODIES.put("/api/v1/ai/candidates/", """
                {"parsedCv": {"skills": ["Java"], "experiences": [], "education": [], "languages": ["Anglais"]},
                 "parsedAt": "2026-09-03T08:00:00Z", "practiceReports": [{"id": "r1", "score": 74}], "careerPath": {"title": "Data engineer"}}
                """);
        BODIES.put("/internal/v1/candidates/" + candidateId + "/export", "{}");
    }

    private void respondAsApplicationAndJobServices() {
        // Same path in both services: the fake answers with the union of their sections.
        BODIES.put("/internal/v1/candidates/" + candidateId + "/export", """
                {"applications": [{"id": "a1", "status": "INTERVIEW", "statusHistory": []}],
                 "messages": [{"applicationId": "a1", "message": "Bonjour"}],
                 "interviews": [], "notifications": [{"message": "Nouvelle étape"}],
                 "pendingApplications": [{"jobId": "j"}], "firstInterviews": [{"status": "SUBMITTED"}], "trackedApplications": [{"title": "Développeur Java"}],
                 "mentoringSessions": [{"goal": "Changer de métier"}], "references": [{"wanted": 2}], "interviewNotes": [{"status": "AGREED"}],
                 "savedJobs": [{"jobId": "j1", "title": "Développeur Java"}], "skillBadges": []}
                """);
    }

    private void createProfileWithCv() throws Exception {
        mockMvc.perform(put("/api/v1/users/candidates/me").with(as(verifier, candidateId, "CANDIDATE"))
                        .contentType(MediaType.APPLICATION_JSON).content(FULL_PROFILE))
                .andExpect(status().isCreated());
        mockMvc.perform(multipart("/api/v1/users/candidates/me/cv")
                        .file(new MockMultipartFile("file", "cv.pdf", MediaType.APPLICATION_PDF_VALUE, PDF))
                        .with(as(verifier, candidateId, "CANDIDATE")))
                .andExpect(status().isOk());
    }

    private boolean auditReceived() throws InterruptedException {
        long deadline = System.currentTimeMillis() + 10_000;
        while (System.currentTimeMillis() < deadline) {
            if (calls().stream().anyMatch(call -> call.path().equals("/internal/v1/audit-events"))) {
                return true;
            }
            Thread.sleep(25);
        }
        return false;
    }

    @Test
    void exportsEverySectionAsAnAttachmentAndIsAudited() throws Exception {
        createProfileWithCv();
        respondAsApplicationAndJobServices();
        String filename = "smartrecruit-export-" + LocalDate.now(ZoneOffset.UTC) + ".json";

        mockMvc.perform(get("/api/v1/users/candidates/me/export").with(as(verifier, candidateId, "CANDIDATE")))
                .andExpect(status().isOk())
                .andExpect(header().string(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"" + filename + "\""))
                .andExpect(header().string(HttpHeaders.CACHE_CONTROL, "no-store"))
                .andExpect(jsonPath("$.candidateId").value(candidateId.toString()))
                .andExpect(jsonPath("$.exportedAt").exists())
                .andExpect(jsonPath("$.account.email").value("alice@example.com"))
                .andExpect(jsonPath("$.account.role").value("CANDIDATE"))
                .andExpect(jsonPath("$.account.emailVerified").value(true))
                .andExpect(jsonPath("$.account.createdAt").value("2026-09-01T08:00:00Z"))
                .andExpect(jsonPath("$.account.status").doesNotExist())
                .andExpect(jsonPath("$.profile.lastName").value("Martin"))
                .andExpect(jsonPath("$.profile.preferences").exists())
                .andExpect(jsonPath("$.profile.skills[0].name").value("Java"))
                .andExpect(jsonPath("$.cv.uploaded").value(true))
                .andExpect(jsonPath("$.cv.analysisStatus").value("PENDING"))
                .andExpect(jsonPath("$.cv.extractedData.skills[0]").value("Java"))
                .andExpect(jsonPath("$.practiceReports[0].score").value(74))
                .andExpect(jsonPath("$.careerPath.title").value("Data engineer"))
                .andExpect(jsonPath("$.applications[0].status").value("INTERVIEW"))
                .andExpect(jsonPath("$.messages[0].message").value("Bonjour"))
                .andExpect(jsonPath("$.interviews.length()").value(0))
                .andExpect(jsonPath("$.notifications[0].message").value("Nouvelle étape"))
                .andExpect(jsonPath("$.pendingApplications.length()").value(1)).andExpect(jsonPath("$.firstInterviews.length()").value(1))
                .andExpect(jsonPath("$.trackedApplications[0].title").value("Développeur Java"))
                .andExpect(jsonPath("$.mentoringSessions[0].goal").value("Changer de métier"))
                .andExpect(jsonPath("$.references[0].wanted").value(2)).andExpect(jsonPath("$.interviewNotes[0].status").value("AGREED"))
                .andExpect(jsonPath("$.savedJobs[0].title").value("Développeur Java"))
                .andExpect(jsonPath("$.skillBadges.length()").value(0))
                .andExpect(content().string(not(containsString("cvStorageKey"))));

        assertThat(calls()).filteredOn(call -> !call.path().equals("/internal/v1/audit-events"))
                .extracting(Call::method, Call::role)
                .containsOnly(org.assertj.core.groups.Tuple.tuple("GET", "SERVICE"));
        assertThat(auditReceived()).isTrue();
        assertThat(calls()).filteredOn(call -> call.path().equals("/internal/v1/audit-events")).singleElement()
                .satisfies(call -> assertThat(call.body()).contains("\"actorId\":\"" + candidateId
                        + "\",\"action\":\"PERSONAL_DATA_EXPORTED\",\"resourceType\":\"CANDIDATE\",\"resourceId\":\""
                        + candidateId + "\""));
    }

    @Test
    void anUnavailableServiceOnlyMarksItsSections() throws Exception {
        createProfileWithCv();
        FAILING.put("/internal/v1/accounts/", 503);
        FAILING.put("/api/v1/ai/", 500);
        FAILING.put("/internal/v1/candidates/", 503);

        mockMvc.perform(get("/api/v1/users/candidates/me/export").with(as(verifier, candidateId, "CANDIDATE")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.account.unavailable").value(true))
                .andExpect(jsonPath("$.profile.lastName").value("Martin"))
                .andExpect(jsonPath("$.cv.uploaded").value(true))
                .andExpect(jsonPath("$.cv.extractedData.unavailable").value(true))
                .andExpect(jsonPath("$.practiceReports.unavailable").value(true))
                .andExpect(jsonPath("$.applications.unavailable").value(true))
                .andExpect(jsonPath("$.messages.unavailable").value(true))
                .andExpect(jsonPath("$.interviews.unavailable").value(true))
                .andExpect(jsonPath("$.notifications.unavailable").value(true))
                .andExpect(jsonPath("$.savedJobs.unavailable").value(true))
                .andExpect(jsonPath("$.skillBadges.unavailable").value(true));
    }

    @Test
    void aCandidateWithoutProfileStillGetsTheOtherSections() throws Exception {
        BODIES.put("/api/v1/ai/candidates/", "{\"parsedCv\": null, \"parsedAt\": null}");

        mockMvc.perform(get("/api/v1/users/candidates/me/export").with(as(verifier, candidateId, "CANDIDATE")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.profile").value(org.hamcrest.Matchers.nullValue()))
                .andExpect(jsonPath("$.cv.uploaded").value(false))
                .andExpect(jsonPath("$.cv.analysisStatus").value(org.hamcrest.Matchers.nullValue()))
                .andExpect(jsonPath("$.cv.extractedData").value(org.hamcrest.Matchers.nullValue()))
                .andExpect(jsonPath("$.account.email").value("alice@example.com"))
                .andExpect(jsonPath("$.applications.unavailable").value(true));
    }

    @Test
    void otherRolesGet403AndNothingIsAudited() throws Exception {
        for (String role : new String[]{"RECRUITER", "ADMIN"}) {
            mockMvc.perform(get("/api/v1/users/candidates/me/export").with(as(verifier, candidateId, role)))
                    .andExpect(status().isForbidden());
        }
        assertThat(calls()).isEmpty();
    }
}
