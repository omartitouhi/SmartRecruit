package com.smartrecruit.auth.oauth;

import com.smartrecruit.auth.model.Account;
import com.smartrecruit.auth.model.AccountStatus;
import com.smartrecruit.auth.model.Role;
import com.smartrecruit.auth.repository.AccountRepository;
import com.smartrecruit.auth.repository.RefreshTokenRepository;
import com.smartrecruit.auth.service.AccountErasureService;
import com.smartrecruit.auth.service.JwtService;
import com.smartrecruit.auth.support.MutableClock;
import com.smartrecruit.auth.support.MutableClockConfig;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;

import java.io.IOException;
import java.net.InetSocketAddress;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.Instant;
import java.util.Base64;
import java.util.List;

import static com.smartrecruit.auth.support.AuthTestHelper.json;
import static com.smartrecruit.auth.support.AuthTestHelper.login;
import static com.smartrecruit.auth.support.AuthTestHelper.register;
import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** BE-AUTH-07: sign-in through a provider, played by a local HTTP server. */
@SpringBootTest
@AutoConfigureMockMvc
@Import(MutableClockConfig.class)
class OAuthIntegrationTest {

    private static final String EMAIL = "alice@example.com";
    private static final String PASSWORD = "Secret123!";

    private static final HttpServer PROVIDER = startProvider();
    private static volatile int tokenStatus;
    private static volatile String tokenBody;
    private static volatile int userStatus;
    private static volatile String userBody;
    private static volatile String receivedForm;
    private static volatile String receivedAuthorization;

    private static HttpServer startProvider() {
        try {
            HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
            server.createContext("/token", exchange -> {
                receivedForm = URLDecoder.decode(new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8),
                        StandardCharsets.UTF_8);
                answer(exchange, tokenStatus, tokenBody);
            });
            server.createContext("/userinfo", exchange -> {
                receivedAuthorization = exchange.getRequestHeaders().getFirst("Authorization");
                answer(exchange, userStatus, userBody);
            });
            server.start();
            return server;
        } catch (IOException e) {
            throw new IllegalStateException(e);
        }
    }

    private static void answer(HttpExchange exchange, int status, String body) throws IOException {
        byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
        exchange.getResponseHeaders().add("Content-Type", "application/json");
        exchange.sendResponseHeaders(status, bytes.length == 0 ? -1 : bytes.length);
        if (bytes.length > 0) {
            exchange.getResponseBody().write(bytes);
        }
        exchange.close();
    }

    @DynamicPropertySource
    static void providers(DynamicPropertyRegistry registry) {
        String base = "http://127.0.0.1:" + PROVIDER.getAddress().getPort();
        for (String name : List.of("google", "linkedin")) {
            String prefix = "auth.oauth.providers." + name;
            registry.add(prefix + ".client-id", () -> name + "-client");
            registry.add(prefix + ".client-secret", () -> name + "-secret");
            registry.add(prefix + ".authorization-uri", () -> "https://" + name + ".test/authorize");
            registry.add(prefix + ".token-uri", () -> base + "/token");
            registry.add(prefix + ".userinfo-uri", () -> base + "/userinfo");
        }
        registry.add("auth.oauth.providers.nosecret.client-id", () -> "only-an-id");
        registry.add("auth.oauth.providers.nosecret.client-secret", () -> "");
        registry.add("auth.oauth.providers.noid.client-id", () -> "");
        registry.add("auth.oauth.providers.noid.client-secret", () -> "only-a-secret");
    }

    @AfterAll
    static void stopProvider() {
        PROVIDER.stop(0);
    }

    @Autowired
    private MockMvc mockMvc;
    @Autowired
    private AccountRepository accounts;
    @Autowired
    private OAuthIdentityRepository identities;
    @Autowired
    private RefreshTokenRepository refreshTokens;
    @Autowired
    private AccountErasureService erasure;
    @Autowired
    private JwtService jwtService;
    @Autowired
    private MutableClock clock;

    @BeforeEach
    void setUp() {
        clock.set(Instant.now());
        identities.deleteAll();
        refreshTokens.deleteAll();
        accounts.deleteAll();
        tokenStatus = 200;
        tokenBody = "{\"access_token\": \"provider-token\"}";
        userStatus = 200;
        providerUser(EMAIL, "true");
        receivedForm = null;
        receivedAuthorization = null;
    }

    private static void providerUser(String email, String verified) {
        userBody = "{\"sub\": \"sub-1\", \"email\": \"%s\", \"email_verified\": %s}".formatted(email, verified);
    }

    private String state(String provider, String role) throws Exception {
        return json(mockMvc.perform(get("/api/v1/auth/oauth/" + provider + "/authorization" + (role == null ? "" : "?role=" + role)))
                .andExpect(status().isOk()), "$.state");
    }

    private ResultActions callback(String provider, String state) throws Exception {
        return mockMvc.perform(post("/api/v1/auth/oauth/" + provider + "/callback").contentType(MediaType.APPLICATION_JSON)
                .content("{\"code\": \"the-code\", \"state\": \"%s\"}".formatted(state)));
    }

    private ResultActions refresh(String token) throws Exception {
        return mockMvc.perform(post("/api/v1/auth/refresh").contentType(MediaType.APPLICATION_JSON)
                .content("{\"refreshToken\": \"%s\"}".formatted(token)));
    }

    private Account account() {
        return accounts.findByEmail(EMAIL).orElseThrow();
    }

    /** Id of the account that a successful callback signs in. */
    private String signedIn(ResultActions result) throws Exception {
        return jwtService.parse(json(result.andExpect(status().isOk()), "$.accessToken")).getSubject();
    }

    @Test
    void offersOnlyTheProvidersWithCredentials() throws Exception {
        mockMvc.perform(get("/api/v1/auth/oauth/providers")).andExpect(status().isOk())
                .andExpect(content().string("[\"google\",\"linkedin\"]"));
        mockMvc.perform(get("/api/v1/auth/oauth/nosecret/authorization")).andExpect(status().isServiceUnavailable());
        mockMvc.perform(get("/api/v1/auth/oauth/noid/authorization")).andExpect(status().isServiceUnavailable());
        mockMvc.perform(get("/api/v1/auth/oauth/facebook/authorization")).andExpect(status().isNotFound());
        callback("facebook", "any").andExpect(status().isNotFound());
    }

    @Test
    void theAuthorizationAddressCarriesTheStateAndTheReturnPage() throws Exception {
        ResultActions result = mockMvc.perform(get("/api/v1/auth/oauth/google/authorization")).andExpect(status().isOk());

        String url = json(result, "$.url");
        assertThat(url).startsWith("https://google.test/authorize?response_type=code&client_id=google-client&")
                .doesNotContain("google-secret");
        assertThat(URLDecoder.decode(url, StandardCharsets.UTF_8))
                .contains("redirect_uri=http://localhost:5173/oauth/callback/google&scope=openid email&state=" + json(result, "$.state"));
    }

    @Test
    void anAdministratorAccountCannotBeAskedFor() throws Exception {
        mockMvc.perform(get("/api/v1/auth/oauth/google/authorization?role=ADMIN")).andExpect(status().isBadRequest());
    }

    @Test
    void signingUpCreatesAVerifiedAccountWithTheChosenRole() throws Exception {
        // LinkedIn has sent email_verified as text.
        providerUser(" Alice@Example.com ", "\"true\"");
        String id = signedIn(callback("linkedin", state("linkedin", "RECRUITER")));

        Account account = account();
        assertThat(id).isEqualTo(account.getId().toString());
        assertThat(account.getRole()).isEqualTo(Role.RECRUITER);
        assertThat(account.isEmailVerified()).isTrue();
        assertThat(identities.findByProviderAndSubject("linkedin", "sub-1").orElseThrow().getAccountId()).isEqualTo(account.getId());
        assertThat(receivedForm).contains("grant_type=authorization_code", "code=the-code", "client_id=linkedin-client",
                "client_secret=linkedin-secret", "redirect_uri=http://localhost:5173/oauth/callback/linkedin");
        assertThat(receivedAuthorization).isEqualTo("Bearer provider-token");
    }

    @Test
    void signingInDoesNotCreateAnAccountForAnUnknownEmail() throws Exception {
        callback("google", state("google", null)).andExpect(status().isNotFound());

        assertThat(accounts.count()).isZero();
        assertThat(identities.count()).isZero();
    }

    @Test
    void aLinkedUserKeepsTheirAccountWhenTheirProviderEmailChanges() throws Exception {
        String id = signedIn(callback("google", state("google", "CANDIDATE")));
        providerUser("alice.new@example.com", "true");

        assertThat(signedIn(callback("google", state("google", null)))).isEqualTo(id);
        assertThat(accounts.count()).isEqualTo(1);
        assertThat(identities.count()).isEqualTo(1);
    }

    @Test
    void aVerifiedAccountIsLinkedAndKeepsItsRoleAndPassword() throws Exception {
        register(mockMvc, EMAIL, PASSWORD, "CANDIDATE");
        Account existing = account();
        existing.setEmailVerified(true);
        accounts.save(existing);

        // The role asked for at sign-up never changes an existing account.
        assertThat(signedIn(callback("google", state("google", "RECRUITER")))).isEqualTo(existing.getId().toString());
        assertThat(signedIn(callback("linkedin", state("linkedin", null)))).isEqualTo(existing.getId().toString());

        assertThat(account().getRole()).isEqualTo(Role.CANDIDATE);
        assertThat(identities.count()).isEqualTo(2);
        login(mockMvc, EMAIL, PASSWORD).andExpect(status().isOk());
    }

    @Test
    void whoeverSignedUpWithAnUnprovenEmailLosesTheAccountToItsOwner() throws Exception {
        register(mockMvc, EMAIL, PASSWORD, "CANDIDATE");
        String squatter = json(login(mockMvc, EMAIL, PASSWORD).andExpect(status().isOk()), "$.refreshToken");
        Account squatted = account();
        squatted.setTotpSecret("secret of the squatter");
        squatted.setTotpEnabledAt(clock.instant());
        accounts.save(squatted);

        String owner = json(callback("google", state("google", null)).andExpect(status().isOk()), "$.refreshToken");

        assertThat(account().isEmailVerified()).isTrue();
        assertThat(account().hasTwoFactor()).isFalse();
        login(mockMvc, EMAIL, PASSWORD).andExpect(status().isUnauthorized());
        refresh(squatter).andExpect(status().isUnauthorized());
        refresh(owner).andExpect(status().isOk());
    }

    @Test
    void anUnverifiedOrMissingProviderEmailNeverOpensAnAccount() throws Exception {
        register(mockMvc, EMAIL, PASSWORD, "CANDIDATE");
        for (String body : List.of(
                "{\"sub\": \"s\", \"email\": \"alice@example.com\", \"email_verified\": false}",
                "{\"sub\": \"s\", \"email\": \"alice@example.com\"}",
                "{\"sub\": \"s\", \"email\": \" \", \"email_verified\": true}",
                "{\"sub\": \"s\", \"email_verified\": true}",
                "{\"email\": \"alice@example.com\", \"email_verified\": true}",
                "")) {
            userBody = body;
            callback("google", state("google", "CANDIDATE")).andExpect(status().is(422));
        }
        assertThat(identities.count()).isZero();
        assertThat(account().isEmailVerified()).isFalse();
    }

    @Test
    void aDisabledAccountStaysClosed() throws Exception {
        signedIn(callback("google", state("google", "CANDIDATE")));
        Account account = account();
        account.setStatus(AccountStatus.DISABLED);
        accounts.save(account);
        refreshTokens.deleteAll();

        callback("google", state("google", null)).andExpect(status().isUnauthorized());
        assertThat(refreshTokens.count()).isZero();
    }

    @Test
    void anErasedAccountIsNoLongerLinked() throws Exception {
        signedIn(callback("google", state("google", "CANDIDATE")));
        erasure.erase(account().getId());

        assertThat(identities.count()).isZero();
        callback("google", state("google", null)).andExpect(status().isNotFound());
    }

    @Test
    void anAlteredStateIsRefusedBeforeCallingTheProvider() throws Exception {
        String[] parts = state("google", "CANDIDATE").split("\\.");
        String payload = new String(Base64.getUrlDecoder().decode(parts[0]), StandardCharsets.UTF_8);
        String promoted = Base64.getUrlEncoder().withoutPadding()
                .encodeToString(payload.replace("CANDIDATE", "ADMIN").getBytes(StandardCharsets.UTF_8));

        for (String state : List.of(promoted + "." + parts[1], parts[0] + ".AAAA", parts[0], "%%%." + parts[1], ".", "")) {
            callback("google", state).andExpect(status().isBadRequest());
        }
        assertThat(receivedForm).isNull();
        assertThat(accounts.count()).isZero();
    }

    @Test
    void aStateOfAnotherProviderOrOlderThanTenMinutesIsRefused() throws Exception {
        String state = state("google", "CANDIDATE");
        callback("linkedin", state).andExpect(status().isBadRequest());

        clock.advance(Duration.ofMinutes(10).plusSeconds(1));
        callback("google", state).andExpect(status().isBadRequest());
        assertThat(receivedForm).isNull();
    }

    @Test
    void aCodeRefusedByTheProviderAsksToTryAgain() throws Exception {
        tokenStatus = 400;
        tokenBody = "{\"error\": \"invalid_grant\"}";

        callback("google", state("google", "CANDIDATE")).andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.message").value("La connexion a expiré ou a été refusée : réessayez"));
        assertThat(receivedAuthorization).isNull();
        assertThat(accounts.count()).isZero();
    }

    @Test
    void aFailingProviderNeverSignsAnyoneIn() throws Exception {
        userStatus = 500;
        callback("google", state("google", "CANDIDATE")).andExpect(status().isServiceUnavailable());

        tokenBody = "<not json";
        callback("google", state("google", "CANDIDATE")).andExpect(status().isServiceUnavailable());

        for (String body : List.of("{}", "")) {
            tokenBody = body;
            callback("google", state("google", "CANDIDATE")).andExpect(status().isBadGateway());
        }
        assertThat(accounts.count()).isZero();
    }
}
