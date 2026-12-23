package com.smartrecruit.auth.service;

import com.jayway.jsonpath.JsonPath;
import com.smartrecruit.auth.model.Account;
import com.smartrecruit.auth.repository.AccountRepository;
import com.smartrecruit.auth.repository.RefreshTokenRepository;
import com.smartrecruit.auth.security.InternalIdentityVerifier;
import com.smartrecruit.auth.support.Caller;
import com.smartrecruit.auth.support.MutableClock;
import com.smartrecruit.auth.support.MutableClockConfig;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;

import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import java.util.stream.Stream;

import static com.smartrecruit.auth.support.AuthTestHelper.json;
import static com.smartrecruit.auth.support.AuthTestHelper.login;
import static com.smartrecruit.auth.support.AuthTestHelper.register;
import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** BE-AUTH-09: set-up, sign-in with a code or a backup code, replay, lockout, switching off. */
@SpringBootTest
@AutoConfigureMockMvc
@Import(MutableClockConfig.class)
class TwoFactorIntegrationTest {

    private static final String EMAIL = "alice@example.com";
    private static final String PASSWORD = "Secret123!";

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

    private Caller caller;

    @BeforeEach
    void setUp() throws Exception {
        clock.set(Instant.now());
        refreshTokenRepository.deleteAll();
        accountRepository.deleteAll();
        register(mockMvc, EMAIL, PASSWORD, "RECRUITER");
        String token = json(login(mockMvc, EMAIL, PASSWORD).andExpect(status().isOk()), "$.accessToken");
        caller = new Caller(identityVerifier, jwtService.parse(token), token);
    }

    private ResultActions call(String action, String body) throws Exception {
        return mockMvc.perform(caller.on(post("/api/v1/auth/2fa/" + action), clock.instant())
                .contentType(MediaType.APPLICATION_JSON).content(body));
    }

    private void expectStatus(boolean enabled, int codesLeft) throws Exception {
        mockMvc.perform(caller.on(get("/api/v1/auth/2fa"), clock.instant()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.enabled").value(enabled))
                .andExpect(jsonPath("$.backupCodesLeft").value(codesLeft));
    }

    private ResultActions enable(String code) throws Exception {
        return call("enable", "{\"code\": \"%s\"}".formatted(code));
    }

    private ResultActions disable(String password) throws Exception {
        return call("disable", "{\"password\": \"%s\"}".formatted(password));
    }

    private ResultActions loginWith(String code) throws Exception {
        return mockMvc.perform(post("/api/v1/auth/login").contentType(MediaType.APPLICATION_JSON)
                .content("{\"email\": \"%s\", \"password\": \"%s\", \"code\": \"%s\"}".formatted(EMAIL, PASSWORD, code)));
    }

    private String newSecret() throws Exception {
        return json(call("setup", "").andExpect(status().isOk()), "$.secret");
    }

    private String codeNow(String secret) {
        return Totp.code(secret, clock.instant().getEpochSecond() / Totp.STEP_SECONDS);
    }

    /** A well-formed code that none of the three accepted steps gives. */
    private String wrongCode(String secret) {
        return Stream.of("000000", "111111", "222222", "333333")
                .filter(code -> Totp.matchingStep(secret, code, clock.instant(), null) < 0).findFirst().orElseThrow();
    }

    /** Switches the protection on, then moves past the code that was used for it. */
    private List<String> protect(String secret) throws Exception {
        String body = enable(codeNow(secret)).andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        clock.advance(Duration.ofSeconds(60));
        return JsonPath.read(body, "$.backupCodes");
    }

    @Test
    void setupAloneChangesNothingAtSignInAndTheSecretIsStoredEncrypted() throws Exception {
        ResultActions setup = call("setup", "").andExpect(status().isOk());
        String secret = json(setup, "$.secret");

        assertThat(secret).matches("[A-Z2-7]{32}");
        assertThat(json(setup, "$.otpauthUrl"))
                .isEqualTo("otpauth://totp/SmartRecruit%3Aalice%40example.com?secret=" + secret + "&issuer=SmartRecruit");
        assertThat(accountRepository.findByEmail(EMAIL).orElseThrow().getTotpSecret()).isNotBlank().doesNotContain(secret);
        expectStatus(false, 0);
        login(mockMvc, EMAIL, PASSWORD).andExpect(status().isOk());
    }

    @Test
    void enablingNeedsASetupAndAValidCode() throws Exception {
        enable("123456").andExpect(status().isConflict());

        String secret = newSecret();
        enable(wrongCode(secret)).andExpect(status().isBadRequest());
        enable("").andExpect(status().isBadRequest()).andExpect(jsonPath("$.fieldErrors.code").exists());
        expectStatus(false, 0);
    }

    @Test
    void aSecondSetupReplacesThePendingSecret() throws Exception {
        String abandoned = newSecret();
        String secret = newSecret();

        assertThat(secret).isNotEqualTo(abandoned);
        enable(codeNow(secret)).andExpect(status().isOk());
    }

    @Test
    void onceEnabledTheSecretCannotBeReplacedWithoutDisablingFirst() throws Exception {
        String secret = newSecret();
        List<String> codes = protect(secret);

        assertThat(codes).hasSize(10).doesNotHaveDuplicates().allMatch(c -> c.matches("[A-HJKMNP-Z2-9]{5}-[A-HJKMNP-Z2-9]{5}"));
        assertThat(accountRepository.findByEmail(EMAIL).orElseThrow().getBackupCodeHashes())
                .doesNotContain(codes.getFirst(), codes.getFirst().replace("-", ""));
        expectStatus(true, 10);
        call("setup", "").andExpect(status().isConflict());
        enable(codeNow(secret)).andExpect(status().isConflict());
        loginWith(codeNow(secret)).andExpect(status().isOk());
    }

    @Test
    void signInAsksForTheCodeOnlyAfterTheRightPassword() throws Exception {
        protect(newSecret());

        login(mockMvc, EMAIL, PASSWORD).andExpect(status().isPreconditionRequired())
                .andExpect(jsonPath("$.accessToken").doesNotExist());
        loginWith("  ").andExpect(status().isPreconditionRequired());
        login(mockMvc, EMAIL, "WrongPass1").andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.message").value("Identifiants invalides"));
    }

    @Test
    void aCodeWorksOnceEvenWithinItsThirtySeconds() throws Exception {
        String secret = newSecret();
        String enabling = codeNow(secret);
        enable(enabling).andExpect(status().isOk());
        loginWith(enabling).andExpect(status().isUnauthorized());

        clock.advance(Duration.ofSeconds(30));
        String code = codeNow(secret);
        loginWith(code.substring(0, 3) + " " + code.substring(3)).andExpect(status().isOk());
        loginWith(code).andExpect(status().isUnauthorized());
    }

    @Test
    void anExpiredCodeIsRefused() throws Exception {
        String secret = newSecret();
        protect(secret);
        String code = codeNow(secret);
        clock.advance(Duration.ofSeconds(90));

        loginWith(code).andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.message").value("Code de vérification incorrect"));
    }

    @Test
    void aBackupCodeWorksOnceHoweverItIsTyped() throws Exception {
        List<String> codes = protect(newSecret());

        loginWith(codes.get(3).toLowerCase().replace("-", " ")).andExpect(status().isOk());
        expectStatus(true, 9);
        loginWith(codes.get(3)).andExpect(status().isUnauthorized());
        loginWith(codes.get(4)).andExpect(status().isOk());
        expectStatus(true, 8);
    }

    @Test
    void onceEveryBackupCodeIsUsedNoneIsAcceptedAgain() throws Exception {
        List<String> codes = protect(newSecret());
        for (String code : codes) {
            loginWith(code).andExpect(status().isOk());
        }

        expectStatus(true, 0);
        loginWith(codes.getFirst()).andExpect(status().isUnauthorized());
    }

    @Test
    void wrongCodesLockTheAccountLikeWrongPasswords() throws Exception {
        String secret = newSecret();
        protect(secret);
        for (int i = 0; i < 4; i++) {
            loginWith(wrongCode(secret)).andExpect(status().isUnauthorized());
        }
        // Being asked for the code does not reset the counter: the password alone proves nothing here.
        login(mockMvc, EMAIL, PASSWORD).andExpect(status().isPreconditionRequired());
        loginWith(wrongCode(secret)).andExpect(status().isUnauthorized());

        loginWith(codeNow(secret)).andExpect(status().isTooManyRequests());
        clock.advance(Duration.ofMinutes(16));
        loginWith(codeNow(secret)).andExpect(status().isOk());
    }

    @Test
    void disablingNeedsThePasswordAndForgetsEverything() throws Exception {
        List<String> codes = protect(newSecret());

        disable("WrongPass1").andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.message").value("Mot de passe incorrect"));
        disable("").andExpect(status().isBadRequest());
        disable(codes.getFirst()).andExpect(status().isBadRequest());
        expectStatus(true, 10);
        login(mockMvc, EMAIL, PASSWORD).andExpect(status().isPreconditionRequired());

        disable(PASSWORD).andExpect(status().isNoContent());
        expectStatus(false, 0);
        login(mockMvc, EMAIL, PASSWORD).andExpect(status().isOk());
        Account account = accountRepository.findByEmail(EMAIL).orElseThrow();
        assertThat(account.getTotpSecret()).isNull();
        assertThat(account.getBackupCodeHashes()).isNull();
        enable("123456").andExpect(status().isConflict());
    }

    @Test
    void anonymousCallersCannotTouchTheProtection() throws Exception {
        mockMvc.perform(get("/api/v1/auth/2fa")).andExpect(status().isUnauthorized());
        for (String action : List.of("setup", "enable", "disable")) {
            mockMvc.perform(post("/api/v1/auth/2fa/" + action).contentType(MediaType.APPLICATION_JSON)
                    .content("{\"code\": \"123456\", \"password\": \"%s\"}".formatted(PASSWORD))).andExpect(status().isUnauthorized());
        }
    }

    @Test
    void anAccountThatNoLongerExistsIsNotFound() throws Exception {
        String id = UUID.randomUUID().toString();
        long now = clock.instant().getEpochSecond();
        mockMvc.perform(get("/api/v1/auth/2fa")
                        .header(InternalIdentityVerifier.USER_ID, id)
                        .header(InternalIdentityVerifier.USER_ROLE, "CANDIDATE")
                        .header(InternalIdentityVerifier.TIMESTAMP, Long.toString(now))
                        .header(InternalIdentityVerifier.SIGNATURE, identityVerifier.sign(id, "CANDIDATE", now)))
                .andExpect(status().isNotFound());
    }
}
