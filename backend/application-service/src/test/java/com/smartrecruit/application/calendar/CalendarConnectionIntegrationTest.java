package com.smartrecruit.application.calendar;

import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.util.MultiValueMap;
import org.springframework.web.util.UriComponentsBuilder;

import java.time.Instant;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** BE-INT-04 — connecting and disconnecting Google Agenda / Outlook with the authorization-code flow and PKCE. */
class CalendarConnectionIntegrationTest extends CalendarTestSupport {

    private final UUID recruiterId = UUID.randomUUID();

    @Test
    void bothProvidersAreListedDisconnected() throws Exception {
        mockMvc.perform(as(get("/api/v1/calendar/connections"), recruiterId, "RECRUITER"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(2))
                .andExpect(jsonPath("$[0].provider").value("google"))
                .andExpect(jsonPath("$[0].label").value("Google Agenda"))
                .andExpect(jsonPath("$[0].configured").value(true))
                .andExpect(jsonPath("$[0].status").value("DISCONNECTED"))
                .andExpect(jsonPath("$[1].provider").value("outlook"))
                .andExpect(jsonPath("$[1].status").value("DISCONNECTED"));
    }

    @Test
    void authorizationUrlCarriesClientRedirectStateAndPkceChallenge() throws Exception {
        String url = com.jayway.jsonpath.JsonPath.read(mockMvc.perform(as(post("/api/v1/calendar/google/authorize"),
                        recruiterId, "RECRUITER")).andExpect(status().isOk()).andReturn().getResponse().getContentAsString(),
                "$.authorizationUrl");
        assertThat(url).startsWith("https://accounts.example/o/oauth2/v2/auth?");
        MultiValueMap<String, String> query = UriComponentsBuilder.fromUriString(url).build().getQueryParams();
        assertThat(query.getFirst("response_type")).isEqualTo("code");
        assertThat(query.getFirst("client_id")).isEqualTo("google-client");
        assertThat(url).contains("redirect_uri=http://frontend.test/recruiter/calendar/callback/google");
        assertThat(query.getFirst("code_challenge_method")).isEqualTo("S256");
        assertThat(query.getFirst("access_type")).isEqualTo("offline");
        assertThat(url).contains("calendar.events");
        CalendarAuthorization pending = calendarAuthorizations.findById(query.getFirst("state")).orElseThrow();
        assertThat(pending.getUserId()).isEqualTo(recruiterId);
        assertThat(query.getFirst("code_challenge")).isEqualTo(CalendarConnectionService.challenge(pending.getCodeVerifier()));
    }

    @Test
    void outlookAuthorizationAsksForOfflineAccess() throws Exception {
        String state = authorize(recruiterId, "outlook");
        assertThat(calendarAuthorizations.findById(state)).get()
                .extracting(CalendarAuthorization::getProvider).isEqualTo(CalendarProvider.OUTLOOK);
        mockMvc.perform(as(post("/api/v1/calendar/outlook/authorize"), recruiterId, "RECRUITER"))
                .andExpect(jsonPath("$.authorizationUrl").value(org.hamcrest.Matchers.containsString("offline_access")))
                .andExpect(jsonPath("$.authorizationUrl").value(org.hamcrest.Matchers.containsString("response_mode=query")));
    }

    @Test
    void callbackExchangesTheCodeWithTheVerifierAndStoresEncryptedTokens() throws Exception {
        String state = authorize(recruiterId, "google");
        String verifier = calendarAuthorizations.findById(state).orElseThrow().getCodeVerifier();
        ProviderStub.on(GOOGLE_TOKEN, 200, tokens("access-secret-1", "refresh-secret-1", 3600, "rh@acme.test"));

        mockMvc.perform(as(post("/api/v1/calendar/google/callback"), recruiterId, "RECRUITER")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"code\":\"4/0Ab-code+x\",\"state\":\"%s\"}".formatted(state)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.provider").value("google"))
                .andExpect(jsonPath("$.status").value("CONNECTED"))
                .andExpect(jsonPath("$.accountEmail").value("rh@acme.test"))
                .andExpect(jsonPath("$.connectedAt").exists())
                .andExpect(jsonPath("$.accessToken").doesNotExist());

        Map<String, String> form = ProviderStub.calls(GOOGLE_TOKEN).getFirst().form();
        assertThat(form).containsEntry("grant_type", "authorization_code").containsEntry("code", "4/0Ab-code+x")
                .containsEntry("code_verifier", verifier).containsEntry("client_id", "google-client")
                .containsEntry("client_secret", "google-secret")
                .containsEntry("redirect_uri", "http://frontend.test/recruiter/calendar/callback/google");
        CalendarConnection stored = calendarConnections.findByUserIdAndProvider(recruiterId, CalendarProvider.GOOGLE).orElseThrow();
        assertThat(stored.getAccessTokenEncrypted()).doesNotContain("access-secret-1");
        assertThat(stored.getRefreshTokenEncrypted()).doesNotContain("refresh-secret-1");
        assertThat(stored.getAccessTokenExpiresAt()).isAfter(Instant.now().plusSeconds(3000));
        assertThat(calendarAuthorizations.findById(state)).isEmpty();

        mockMvc.perform(as(get("/api/v1/calendar/connections"), recruiterId, "RECRUITER"))
                .andExpect(jsonPath("$[0].status").value("CONNECTED"))
                .andExpect(jsonPath("$[1].status").value("DISCONNECTED"));
    }

    @Test
    void stateIsSingleUse() throws Exception {
        String state = authorize(recruiterId, "google");
        ProviderStub.on(GOOGLE_TOKEN, 200, tokens("a", "r", 3600, "rh@acme.test"));
        String body = "{\"code\":\"c\",\"state\":\"%s\"}".formatted(state);
        mockMvc.perform(as(post("/api/v1/calendar/google/callback"), recruiterId, "RECRUITER")
                .contentType(MediaType.APPLICATION_JSON).content(body)).andExpect(status().isOk());
        mockMvc.perform(as(post("/api/v1/calendar/google/callback"), recruiterId, "RECRUITER")
                        .contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.message").value(org.hamcrest.Matchers.containsString("relancez")));
    }

    @Test
    void stateIssuedToAnotherRecruiterOrProviderIsRefused() throws Exception {
        String state = authorize(recruiterId, "google");
        mockMvc.perform(as(post("/api/v1/calendar/google/callback"), UUID.randomUUID(), "RECRUITER")
                        .contentType(MediaType.APPLICATION_JSON).content("{\"code\":\"c\",\"state\":\"%s\"}".formatted(state)))
                .andExpect(status().isBadRequest());

        String other = authorize(recruiterId, "google");
        mockMvc.perform(as(post("/api/v1/calendar/outlook/callback"), recruiterId, "RECRUITER")
                        .contentType(MediaType.APPLICATION_JSON).content("{\"code\":\"c\",\"state\":\"%s\"}".formatted(other)))
                .andExpect(status().isBadRequest());
        assertThat(ProviderStub.calls(GOOGLE_TOKEN)).isEmpty();
        assertThat(ProviderStub.calls(MS_TOKEN)).isEmpty();
    }

    @Test
    void expiredStateIsRefused() throws Exception {
        String state = authorize(recruiterId, "google");
        CalendarAuthorization pending = calendarAuthorizations.findById(state).orElseThrow();
        pending.setExpiresAt(Instant.now().minusSeconds(1));
        calendarAuthorizations.save(pending);
        mockMvc.perform(as(post("/api/v1/calendar/google/callback"), recruiterId, "RECRUITER")
                        .contentType(MediaType.APPLICATION_JSON).content("{\"code\":\"c\",\"state\":\"%s\"}".formatted(state)))
                .andExpect(status().isBadRequest());
    }

    @Test
    void codeRefusedByTheProviderIsABadGateway() throws Exception {
        String state = authorize(recruiterId, "outlook");
        ProviderStub.on(MS_TOKEN, 400, "{\"error\":\"invalid_grant\"}");
        mockMvc.perform(as(post("/api/v1/calendar/outlook/callback"), recruiterId, "RECRUITER")
                        .contentType(MediaType.APPLICATION_JSON).content("{\"code\":\"c\",\"state\":\"%s\"}".formatted(state)))
                .andExpect(status().isBadGateway());
        assertThat(calendarConnections.findByUserId(recruiterId)).isEmpty();
    }

    @Test
    void tokenAnswerWithoutAccessTokenIsABadGateway() throws Exception {
        String state = authorize(recruiterId, "google");
        ProviderStub.on(GOOGLE_TOKEN, 200, "{\"token_type\":\"Bearer\"}");
        mockMvc.perform(as(post("/api/v1/calendar/google/callback"), recruiterId, "RECRUITER")
                        .contentType(MediaType.APPLICATION_JSON).content("{\"code\":\"c\",\"state\":\"%s\"}".formatted(state)))
                .andExpect(status().isBadGateway());
    }

    @Test
    void missingCodeIsABadRequest() throws Exception {
        mockMvc.perform(as(post("/api/v1/calendar/google/callback"), recruiterId, "RECRUITER")
                        .contentType(MediaType.APPLICATION_JSON).content("{\"state\":\"s\"}"))
                .andExpect(status().isBadRequest());
    }

    @Test
    void outlookAccountEmailFallsBackToPreferredUsername() throws Exception {
        connect(recruiterId, "outlook", MS_TOKEN, "{\"access_token\":\"a\",\"refresh_token\":\"r\",\"expires_in\":3600,"
                + "\"id_token\":\"" + idToken("{\"preferred_username\":\"rh@contoso.test\"}") + "\"}");
        mockMvc.perform(as(get("/api/v1/calendar/connections"), recruiterId, "RECRUITER"))
                .andExpect(jsonPath("$[1].status").value("CONNECTED"))
                .andExpect(jsonPath("$[1].accountEmail").value("rh@contoso.test"));
    }

    @Test
    void reconnectingReplacesTheTokensOfTheSameConnection() throws Exception {
        connect(recruiterId, "google", GOOGLE_TOKEN, tokens("a1", "r1", 3600, "old@acme.test"));
        UUID id = calendarConnections.findByUserIdAndProvider(recruiterId, CalendarProvider.GOOGLE).orElseThrow().getId();
        connect(recruiterId, "google", GOOGLE_TOKEN, tokens("a2", "r2", 3600, "new@acme.test"));
        assertThat(calendarConnections.findByUserId(recruiterId)).singleElement()
                .satisfies(connection -> {
                    assertThat(connection.getId()).isEqualTo(id);
                    assertThat(connection.getAccountEmail()).isEqualTo("new@acme.test");
                });
    }

    @Test
    void disconnectRevokesAtGoogleAndForgetsTokensAndEvents() throws Exception {
        connect(recruiterId, "google", GOOGLE_TOKEN, tokens("a1", "refresh-1", 3600, "rh@acme.test"));
        eventLinks.save(CalendarEventLink.builder().id(UUID.randomUUID()).applicationId(UUID.randomUUID())
                .userId(recruiterId).provider(CalendarProvider.GOOGLE).externalEventId("evt").build());
        ProviderStub.on(GOOGLE_REVOKE, 200, "");

        mockMvc.perform(as(delete("/api/v1/calendar/google"), recruiterId, "RECRUITER")).andExpect(status().isNoContent());

        assertThat(ProviderStub.calls(GOOGLE_REVOKE)).singleElement()
                .satisfies(call -> assertThat(call.form()).containsEntry("token", "refresh-1"));
        assertThat(calendarConnections.findByUserId(recruiterId)).isEmpty();
        assertThat(eventLinks.findAll()).isEmpty();
        mockMvc.perform(as(get("/api/v1/calendar/connections"), recruiterId, "RECRUITER"))
                .andExpect(jsonPath("$[0].status").value("DISCONNECTED"));
    }

    @Test
    void disconnectSucceedsWhenRevocationFailsOrNothingIsConnected() throws Exception {
        connect(recruiterId, "google", GOOGLE_TOKEN, tokens("a1", "r1", 3600, "rh@acme.test"));
        ProviderStub.on(GOOGLE_REVOKE, 500, "");
        mockMvc.perform(as(delete("/api/v1/calendar/google"), recruiterId, "RECRUITER")).andExpect(status().isNoContent());
        assertThat(calendarConnections.findByUserId(recruiterId)).isEmpty();

        connect(recruiterId, "outlook", MS_TOKEN, tokens("a1", "r1", 3600, "rh@acme.test"));
        mockMvc.perform(as(delete("/api/v1/calendar/outlook"), recruiterId, "RECRUITER")).andExpect(status().isNoContent());
        mockMvc.perform(as(delete("/api/v1/calendar/outlook"), recruiterId, "RECRUITER")).andExpect(status().isNoContent());
        assertThat(calendarConnections.findByUserId(recruiterId)).isEmpty();
    }
}
