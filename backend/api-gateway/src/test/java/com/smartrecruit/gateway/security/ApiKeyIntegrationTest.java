package com.smartrecruit.gateway.security;

import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.mock.web.MockFilterChain;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;

import java.io.IOException;
import java.net.InetSocketAddress;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

import static org.assertj.core.api.Assertions.assertThat;

/** BE-API-01: public API opened by {@code X-Api-Key}. One HTTP server plays user-service (key lookup) and the backends. */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class ApiKeyIntegrationTest {

    private static final String JOBS = "/api/public/v1/jobs";
    private static final String KEY = "sr_live_key";
    private static final String LOOKUP = "/internal/v1/api-keys/";

    private static final HttpServer SERVER;
    /** Status and body answered to the lookup of a key hash; 404 for the others. */
    private static final Map<String, Map.Entry<Integer, String>> KEYS = new ConcurrentHashMap<>();
    private static final Map<String, String> LOOKUP_HEADERS = new ConcurrentHashMap<>();
    /** Headers of the last request by proxied path. */
    private static final Map<String, Map<String, String>> PROXIED = new ConcurrentHashMap<>();

    static {
        try {
            SERVER = HttpServer.create(new InetSocketAddress("localhost", 0), 0);
        } catch (IOException e) {
            throw new IllegalStateException(e);
        }
        SERVER.createContext("/", exchange -> {
            String path = exchange.getRequestURI().getPath();
            Map<String, String> headers = new ConcurrentHashMap<>();
            exchange.getRequestHeaders().forEach((name, values) -> headers.put(name.toLowerCase(), String.join(",", values)));
            Map.Entry<Integer, String> answer;
            if (path.startsWith(LOOKUP)) {
                LOOKUP_HEADERS.putAll(headers);
                answer = KEYS.getOrDefault(path.substring(LOOKUP.length()), Map.entry(404, "{}"));
            } else {
                PROXIED.put(path, headers);
                answer = Map.entry(200, "[]");
            }
            byte[] body = answer.getValue().getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().add("Content-Type", "application/json");
            exchange.sendResponseHeaders(answer.getKey(), body.length == 0 ? -1 : body.length);
            exchange.getResponseBody().write(body);
            exchange.close();
        });
        SERVER.start();
    }

    @DynamicPropertySource
    static void routeEverythingToTheServer(DynamicPropertyRegistry registry) {
        for (String service : List.of("auth-service", "user-service", "job-service", "application-service",
                "dashboard-service", "ai-service")) {
            registry.add("services." + service + ".uri", ApiKeyIntegrationTest::uri);
        }
    }

    private static String uri() {
        return "http://localhost:" + SERVER.getAddress().getPort();
    }

    @AfterAll
    static void stopServer() {
        SERVER.stop(0);
    }

    @LocalServerPort
    private int port;

    @Autowired
    private GatewaySecurityProperties properties;

    private final HttpClient client = HttpClient.newHttpClient();
    private final UUID company = UUID.randomUUID();

    @BeforeEach
    void reset() throws Exception {
        KEYS.clear();
        PROXIED.clear();
        LOOKUP_HEADERS.clear();
        keyOf(KEY, company);
    }

    private static void answerFor(String key, int status, String body) throws Exception {
        KEYS.put(HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(key.getBytes(StandardCharsets.UTF_8))),
                Map.entry(status, body));
    }

    private static void keyOf(String key, UUID companyId) throws Exception {
        answerFor(key, 200, "{\"companyId\": \"" + companyId + "\"}");
    }

    private HttpResponse<String> call(String method, String path, Map<String, String> headers) throws Exception {
        HttpRequest.Builder builder = HttpRequest.newBuilder(URI.create("http://localhost:" + port + path))
                .method(method, HttpRequest.BodyPublishers.noBody());
        headers.forEach(builder::header);
        return client.send(builder.build(), HttpResponse.BodyHandlers.ofString());
    }

    private String signature(Map<String, String> headers, String id, String role) {
        return InternalIdentityHeaders.sign(properties.internalAuth().secret(), id, role,
                Long.parseLong(headers.get("x-auth-timestamp")));
    }

    @Test
    void aValidKeyOpensBothPathsAsTheSignedPartnerIdentityOfItsCompany() throws Exception {
        for (String path : List.of(JOBS, "/api/public/v1/applications")) {
            assertThat(call("GET", path, Map.of("X-Api-Key", " " + KEY + " ")).statusCode()).as(path).isEqualTo(200);

            Map<String, String> headers = PROXIED.get(path);
            assertThat(headers).containsEntry("x-auth-user-id", company.toString()).containsEntry("x-auth-user-role", "PARTNER");
            assertThat(headers.get("x-auth-signature")).isEqualTo(signature(headers, company.toString(), "PARTNER"));
        }
        assertThat(LOOKUP_HEADERS).containsEntry("x-auth-user-role", "SERVICE");
        assertThat(LOOKUP_HEADERS.get("x-auth-signature"))
                .isEqualTo(signature(LOOKUP_HEADERS, new UUID(0, 0).toString(), "SERVICE"));
    }

    @Test
    void identityHeadersForgedByTheClientAreReplaced() throws Exception {
        call("GET", JOBS, Map.of("X-Api-Key", KEY, "x-auth-user-id", UUID.randomUUID().toString(), "X-Auth-User-Role", "ADMIN",
                "X-Auth-Signature", "forged", "X-Auth-Email-Verified", "true"));

        Map<String, String> headers = PROXIED.get(JOBS);
        assertThat(headers).containsEntry("x-auth-user-id", company.toString()).containsEntry("x-auth-user-role", "PARTNER")
                .doesNotContainKey("x-auth-email-verified");
        assertThat(headers.get("x-auth-signature")).isEqualTo(signature(headers, company.toString(), "PARTNER"));
    }

    @Test
    void missingBlankUnknownOrRevokedKeysAreRefusedWithoutReachingTheService() throws Exception {
        List<Map<String, String>> refused = List.of(Map.of(), Map.of("X-Api-Key", "  "), Map.of("X-Api-Key", "unknown-or-revoked"),
                Map.of("X-Auth-User-Id", company.toString(), "X-Auth-User-Role", "PARTNER"));

        for (Map<String, String> headers : refused) {
            HttpResponse<String> response = call("GET", JOBS, headers);
            assertThat(response.statusCode()).as(headers.toString()).isEqualTo(401);
            assertThat(response.body()).contains("Clé d'API absente, inconnue ou révoquée");
        }
        answerFor("empty-answer", 200, "");
        assertThat(call("GET", JOBS, Map.of("X-Api-Key", "empty-answer")).statusCode()).isEqualTo(401);
        assertThat(PROXIED).isEmpty();
    }

    @Test
    void thePublicApiIsReadOnly() throws Exception {
        for (String method : List.of("POST", "PUT", "DELETE")) {
            assertThat(call(method, JOBS, Map.of("X-Api-Key", KEY)).statusCode()).as(method).isEqualTo(405);
        }
        assertThat(PROXIED).isEmpty();
        assertThat(LOOKUP_HEADERS).isEmpty();
    }

    @Test
    void aKeyOpensNothingElseThanThePublicPaths() throws Exception {
        for (String path : List.of("/api/v1/jobs/saved", JOBS + "/" + UUID.randomUUID(), "/api/public/v1/users")) {
            assertThat(call("GET", path, Map.of("X-Api-Key", KEY)).statusCode()).as(path).isEqualTo(401);
        }
        assertThat(PROXIED).isEmpty();
    }

    @Test
    void aFailingOrUnreachableUserServiceGives503() throws Exception {
        answerFor(KEY, 500, "boom");
        assertThat(call("GET", JOBS, Map.of("X-Api-Key", KEY)).statusCode()).isEqualTo(503);
        assertThat(PROXIED).isEmpty();

        ApiKeyFilter unreachable = new ApiKeyFilter("http://localhost:9", properties, Clock.systemUTC(), new Redis("", 0, "", Clock.systemUTC()));
        assertThat(filter(unreachable, KEY).getStatus()).isEqualTo(503);
    }

    private static MockHttpServletResponse filter(ApiKeyFilter filter, String key) throws Exception {
        MockHttpServletRequest request = new MockHttpServletRequest("GET", JOBS);
        request.addHeader("X-Api-Key", key);
        MockHttpServletResponse response = new MockHttpServletResponse();
        filter.doFilter(request, response, new MockFilterChain());
        return response;
    }

    @Test
    void theQuotaIsSharedByTheKeysOfACompanyAndResetsEveryMinute() throws Exception {
        keyOf("second-key", company);
        keyOf("other-company", UUID.randomUUID());
        Instant[] now = {Instant.parse("2026-10-17T10:00:15Z")};
        ApiKeyFilter filter = new ApiKeyFilter(uri(), properties, new Clock() {
            @Override
            public ZoneOffset getZone() {
                return ZoneOffset.UTC;
            }

            @Override
            public Clock withZone(java.time.ZoneId zone) {
                return this;
            }

            @Override
            public Instant instant() {
                return now[0];
            }
        }, new Redis("", 0, "", Clock.systemUTC()));
        for (int i = 0; i < ApiKeyFilter.MAX_PER_MINUTE; i++) {
            assertThat(filter(filter, i % 2 == 0 ? KEY : "second-key").getStatus()).isEqualTo(200);
        }

        MockHttpServletResponse blocked = filter(filter, "second-key");
        assertThat(blocked.getStatus()).isEqualTo(429);
        assertThat(blocked.getHeader("Retry-After")).isEqualTo("45");
        assertThat(filter(filter, "other-company").getStatus()).isEqualTo(200);

        now[0] = now[0].plusSeconds(45);
        assertThat(filter(filter, KEY).getStatus()).isEqualTo(200);
    }
}
