package com.smartrecruit.auth.controller;

import com.smartrecruit.auth.model.RefreshToken;
import com.smartrecruit.auth.repository.AccountRepository;
import com.smartrecruit.auth.repository.RefreshTokenRepository;
import com.smartrecruit.auth.security.InternalIdentityVerifier;
import com.smartrecruit.auth.service.JwtService;
import com.smartrecruit.auth.support.Caller;
import com.smartrecruit.auth.support.MutableClock;
import com.smartrecruit.auth.support.MutableClockConfig;
import io.jsonwebtoken.Claims;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

import java.time.Duration;
import java.time.Instant;
import java.util.UUID;

import static com.smartrecruit.auth.support.AuthTestHelper.json;
import static com.smartrecruit.auth.support.AuthTestHelper.register;
import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.hasSize;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** BE-AUTH-10: list of the signed-in devices and their revocation. */
@SpringBootTest
@AutoConfigureMockMvc
@Import(MutableClockConfig.class)
class SessionIntegrationTest {

    private static final String ALICE = "alice@example.com";
    private static final String BOB = "bob@example.com";
    private static final String PASSWORD = "Secret123!";

    private record SignedIn(Caller caller, String refreshToken, String sessionId) {
    }

    @Autowired
    private MockMvc mockMvc;
    @Autowired
    private AccountRepository accountRepository;
    @Autowired
    private RefreshTokenRepository refreshTokenRepository;
    @Autowired
    private JwtService jwtService;
    @Autowired
    private InternalIdentityVerifier identityVerifier;
    @Autowired
    private MutableClock clock;

    @BeforeEach
    void setUp() throws Exception {
        clock.set(Instant.now());
        refreshTokenRepository.deleteAll();
        accountRepository.deleteAll();
        register(mockMvc, ALICE, PASSWORD, "CANDIDATE");
        register(mockMvc, BOB, PASSWORD, "CANDIDATE");
    }

    private SignedIn signIn(String email, String userAgent, String forwardedFor) throws Exception {
        MockHttpServletRequestBuilder request = post("/api/v1/auth/login").contentType(MediaType.APPLICATION_JSON)
                .content("{\"email\": \"%s\", \"password\": \"%s\"}".formatted(email, PASSWORD));
        if (userAgent != null) {
            request.header("User-Agent", userAgent);
        }
        if (forwardedFor != null) {
            request.header("X-Forwarded-For", forwardedFor);
        }
        return signedIn(mockMvc.perform(request).andExpect(status().isOk()));
    }

    private SignedIn signedIn(ResultActions tokens) throws Exception {
        String access = json(tokens, "$.accessToken");
        Claims claims = jwtService.parse(access);
        return new SignedIn(new Caller(identityVerifier, claims, access), json(tokens, "$.refreshToken"),
                claims.get(JwtService.SESSION_CLAIM, String.class));
    }

    private ResultActions refresh(SignedIn device) throws Exception {
        return mockMvc.perform(post("/api/v1/auth/refresh").contentType(MediaType.APPLICATION_JSON)
                .content("{\"refreshToken\": \"%s\"}".formatted(device.refreshToken())));
    }

    private ResultActions as(SignedIn device, MockHttpServletRequestBuilder request) throws Exception {
        return mockMvc.perform(device.caller().on(request, clock.instant()));
    }

    private ResultActions list(SignedIn device) throws Exception {
        return as(device, get("/api/v1/auth/sessions")).andExpect(status().isOk());
    }

    @Test
    void listsOnlyTheCallersDevicesWithAShortenedAddress() throws Exception {
        SignedIn laptop = signIn(ALICE, "Firefox", "41.226.12.7, 10.0.0.1");
        signIn(ALICE, "x".repeat(400), "2001:db8:1:2::7");
        signIn(BOB, "Chrome", null);

        list(laptop)
                .andExpect(jsonPath("$", hasSize(2)))
                .andExpect(jsonPath("$[?(@.current == true)]", hasSize(1)))
                .andExpect(jsonPath("$[?(@.current == true)].id").value(laptop.sessionId()))
                .andExpect(jsonPath("$[?(@.current == true)].userAgent").value("Firefox"))
                .andExpect(jsonPath("$[?(@.current == true)].ip").value("41.226.12.x"))
                .andExpect(jsonPath("$[?(@.current == false)].ip").value("2001:db8:1:…"))
                .andExpect(jsonPath("$[?(@.current == false)].userAgent").value("x".repeat(300)));
    }

    @Test
    void aForgedOrMissingDeviceDescriptionDoesNotPreventSigningIn() throws Exception {
        SignedIn device = signIn(ALICE, null, "<script>");

        RefreshToken stored = refreshTokenRepository.findAll().getFirst();
        assertThat(stored.getIp()).isNull();
        assertThat(stored.getUserAgent()).isNull();
        list(device).andExpect(jsonPath("$", hasSize(1)));

        // A blank header falls back to the address of the connection.
        signIn(BOB, null, " ");
        assertThat(refreshTokenRepository.findAll()).extracting(RefreshToken::getIp).contains("127.0.0.x");
    }

    @Test
    void aRefreshContinuesTheSameSession() throws Exception {
        SignedIn device = signIn(ALICE, "Firefox", null);
        clock.advance(Duration.ofMinutes(30));
        SignedIn refreshed = signedIn(refresh(device).andExpect(status().isOk()));

        assertThat(refreshed.sessionId()).isEqualTo(device.sessionId());
        list(refreshed).andExpect(jsonPath("$", hasSize(1))).andExpect(jsonPath("$[0].current").value(true));
    }

    @Test
    void aRevokedSessionCannotBeRenewedAndTheOthersGoOn() throws Exception {
        SignedIn laptop = signIn(ALICE, "Firefox", null);
        SignedIn phone = signIn(ALICE, "Phone", null);

        as(laptop, delete("/api/v1/auth/sessions/" + phone.sessionId())).andExpect(status().isNoContent());

        refresh(phone).andExpect(status().isUnauthorized());
        list(laptop).andExpect(jsonPath("$", hasSize(1)));
        as(laptop, delete("/api/v1/auth/sessions/" + phone.sessionId())).andExpect(status().isNotFound());
        refresh(laptop).andExpect(status().isOk());
    }

    @Test
    void someoneElsesSessionCannotBeRevoked() throws Exception {
        SignedIn alice = signIn(ALICE, "Firefox", null);
        SignedIn bob = signIn(BOB, "Chrome", null);

        as(bob, delete("/api/v1/auth/sessions/" + alice.sessionId())).andExpect(status().isNotFound());
        as(bob, delete("/api/v1/auth/sessions")).andExpect(status().isNoContent());

        refresh(alice).andExpect(status().isOk());
    }

    @Test
    void signingOutEverywhereKeepsOnlyTheCurrentSession() throws Exception {
        SignedIn laptop = signIn(ALICE, "Firefox", null);
        SignedIn phone = signIn(ALICE, "Phone", null);
        SignedIn tablet = signIn(ALICE, "Tablet", null);

        as(laptop, delete("/api/v1/auth/sessions")).andExpect(status().isNoContent());

        refresh(phone).andExpect(status().isUnauthorized());
        refresh(tablet).andExpect(status().isUnauthorized());
        refresh(laptop).andExpect(status().isOk());
    }

    @Test
    void anExpiredSessionIsNotListed() throws Exception {
        signIn(ALICE, "Old", null);
        clock.advance(Duration.ofDays(7).plusMinutes(1));
        SignedIn fresh = signIn(ALICE, "New", null);

        list(fresh).andExpect(jsonPath("$", hasSize(1))).andExpect(jsonPath("$[0].userAgent").value("New"));
    }

    @Test
    void aTokenIssuedBeforeTheFeatureIsItsOwnSession() throws Exception {
        SignedIn old = signIn(ALICE, "Old", null);
        RefreshToken stored = refreshTokenRepository.findAll().getFirst();
        stored.setSessionId(null);
        stored.setSessionStartedAt(null);
        refreshTokenRepository.save(stored);

        list(old).andExpect(jsonPath("$[0].id").value(stored.getId().toString()))
                .andExpect(jsonPath("$[0].startedAt").isNotEmpty())
                .andExpect(jsonPath("$[0].current").value(false));

        // It gets a real session at its next refresh.
        SignedIn renewed = signedIn(refresh(old).andExpect(status().isOk()));
        list(renewed).andExpect(jsonPath("$", hasSize(1))).andExpect(jsonPath("$[0].id").value(renewed.sessionId()))
                .andExpect(jsonPath("$[0].current").value(true));
    }

    @Test
    void anUnreadableAccessTokenMarksNoSessionAsCurrent() throws Exception {
        Caller caller = signIn(ALICE, "Firefox", null).caller();
        Caller truncated = new Caller(identityVerifier, caller.claims(), caller.accessToken().substring(0, 40));

        mockMvc.perform(truncated.on(get("/api/v1/auth/sessions"), clock.instant()))
                .andExpect(status().isOk()).andExpect(jsonPath("$[0].current").value(false));
    }

    @Test
    void sessionsNeedASignedInCaller() throws Exception {
        mockMvc.perform(get("/api/v1/auth/sessions")).andExpect(status().isUnauthorized());
        mockMvc.perform(delete("/api/v1/auth/sessions")).andExpect(status().isUnauthorized());
        mockMvc.perform(delete("/api/v1/auth/sessions/" + UUID.randomUUID())).andExpect(status().isUnauthorized());
    }
}
