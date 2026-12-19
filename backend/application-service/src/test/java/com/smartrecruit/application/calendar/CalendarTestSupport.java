package com.smartrecruit.application.calendar;

import com.jayway.jsonpath.JsonPath;
import com.smartrecruit.application.support.ApiTestSupport;
import org.junit.jupiter.api.BeforeEach;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.web.util.UriComponentsBuilder;

import java.nio.charset.StandardCharsets;
import java.util.Base64;
import java.util.UUID;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** Both providers configured, every endpoint pointed to {@link ProviderStub} (BE-INT-04). */
abstract class CalendarTestSupport extends ApiTestSupport {

    static final String GOOGLE_TOKEN = "POST /google/token";
    static final String GOOGLE_REVOKE = "POST /google/revoke";
    static final String GOOGLE_EVENTS = "/google/calendar/v3/calendars/primary/events";
    static final String MS_TOKEN = "POST /ms/token";
    static final String MS_EVENTS = "/ms/v1.0/me/events";

    @DynamicPropertySource
    static void providers(DynamicPropertyRegistry registry) {
        // Own in-memory database: this extra context must not drop the shared schema of the other contexts on shutdown.
        registry.add("spring.datasource.url", () -> "jdbc:h2:mem:application_calendar_db;MODE=PostgreSQL;DB_CLOSE_DELAY=-1");
        registry.add("calendar.google.client-id", () -> "google-client");
        registry.add("calendar.google.client-secret", () -> "google-secret");
        registry.add("calendar.google.authorization-uri", () -> "https://accounts.example/o/oauth2/v2/auth");
        registry.add("calendar.google.token-uri", () -> ProviderStub.uri() + "/google/token");
        registry.add("calendar.google.revoke-uri", () -> ProviderStub.uri() + "/google/revoke");
        registry.add("calendar.google.api-base-uri", () -> ProviderStub.uri() + "/google/calendar/v3");
        registry.add("calendar.outlook.client-id", () -> "ms-client");
        registry.add("calendar.outlook.client-secret", () -> "ms-secret");
        registry.add("calendar.outlook.authorization-uri", () -> "https://login.example/common/oauth2/v2.0/authorize");
        registry.add("calendar.outlook.token-uri", () -> ProviderStub.uri() + "/ms/token");
        registry.add("calendar.outlook.revoke-uri", () -> "");
        registry.add("calendar.outlook.api-base-uri", () -> ProviderStub.uri() + "/ms/v1.0");
    }

    @Autowired
    protected CalendarConnectionRepository calendarConnections;

    @Autowired
    protected CalendarAuthorizationRepository calendarAuthorizations;

    @Autowired
    protected CalendarEventLinkRepository eventLinks;

    @BeforeEach
    void resetCalendar() {
        ProviderStub.reset();
        eventLinks.deleteAll();
        calendarAuthorizations.deleteAll();
        calendarConnections.deleteAll();
    }

    static String idToken(String claimsJson) {
        Base64.Encoder encoder = Base64.getUrlEncoder().withoutPadding();
        return encoder.encodeToString("{\"alg\":\"RS256\"}".getBytes(StandardCharsets.UTF_8)) + "."
                + encoder.encodeToString(claimsJson.getBytes(StandardCharsets.UTF_8)) + ".signature";
    }

    static String tokens(String access, String refresh, long expiresIn, String email) {
        return "{\"access_token\":\"%s\",\"refresh_token\":\"%s\",\"expires_in\":%d,\"token_type\":\"Bearer\",\"id_token\":\"%s\"}"
                .formatted(access, refresh, expiresIn, idToken("{\"email\":\"" + email + "\"}"));
    }

    /** Starts the flow and returns the state put in the authorization URL. */
    String authorize(UUID recruiterId, String provider) throws Exception {
        String body = mockMvc.perform(as(post("/api/v1/calendar/" + provider + "/authorize"), recruiterId, "RECRUITER"))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        String url = JsonPath.read(body, "$.authorizationUrl");
        return UriComponentsBuilder.fromUriString(url).build().getQueryParams().getFirst("state");
    }

    /** Full connection with the given token endpoint answer. */
    void connect(UUID recruiterId, String provider, String tokenRoute, String tokenAnswer) throws Exception {
        String state = authorize(recruiterId, provider);
        ProviderStub.on(tokenRoute, 200, tokenAnswer);
        mockMvc.perform(as(post("/api/v1/calendar/" + provider + "/callback"), recruiterId, "RECRUITER")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"code\":\"code-123\",\"state\":\"%s\"}".formatted(state)))
                .andExpect(status().isOk());
    }
}
