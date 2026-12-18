package com.smartrecruit.auth.controller;

import com.smartrecruit.auth.model.Account;
import com.smartrecruit.auth.repository.AccountRepository;
import com.smartrecruit.auth.repository.EmailVerificationTokenRepository;
import com.smartrecruit.auth.repository.RefreshTokenRepository;
import com.smartrecruit.auth.security.InternalIdentityVerifier;
import com.smartrecruit.auth.service.AccountErasureService;
import com.smartrecruit.auth.service.EmailVerificationNotifier;
import com.smartrecruit.auth.service.JwtService;
import com.smartrecruit.auth.support.MutableClock;
import com.smartrecruit.auth.support.MutableClockConfig;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.context.annotation.Primary;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.web.util.UriComponentsBuilder;

import java.time.Duration;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CopyOnWriteArrayList;

import static com.smartrecruit.auth.support.AuthTestHelper.json;
import static com.smartrecruit.auth.support.AuthTestHelper.login;
import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * BE-AUTH-08: verification link at sign-up, verify (204 / 400 / 410), resend, JWT claim.
 */
@SpringBootTest
@AutoConfigureMockMvc
@Import({MutableClockConfig.class, EmailVerificationIntegrationTest.CapturingConfig.class})
class EmailVerificationIntegrationTest {

    private static final String EMAIL = "carla@example.com";
    private static final String PASSWORD = "Secret123!";

    record Sent(String email, String link) {
        String token() {
            return UriComponentsBuilder.fromUriString(link).build().getQueryParams().getFirst("token");
        }
    }

    static class CapturingNotifier implements EmailVerificationNotifier {
        final List<Sent> sent = new CopyOnWriteArrayList<>();

        @Override
        public void sendVerificationLink(String email, String verificationLink) {
            sent.add(new Sent(email, verificationLink));
        }
    }

    @TestConfiguration
    static class CapturingConfig {
        @Bean
        @Primary
        CapturingNotifier capturingVerificationNotifier() {
            return new CapturingNotifier();
        }
    }

    @Autowired
    private MockMvc mockMvc;
    @Autowired
    private AccountRepository accountRepository;
    @Autowired
    private EmailVerificationTokenRepository tokenRepository;
    @Autowired
    private RefreshTokenRepository refreshTokenRepository;
    @Autowired
    private CapturingNotifier notifier;
    @Autowired
    private MutableClock clock;
    @Autowired
    private JwtService jwtService;
    @Autowired
    private InternalIdentityVerifier identityVerifier;
    @Autowired
    private AccountErasureService erasureService;

    @BeforeEach
    void setUp() throws Exception {
        clock.set(Instant.now().truncatedTo(ChronoUnit.MILLIS));
        tokenRepository.deleteAll();
        refreshTokenRepository.deleteAll();
        accountRepository.deleteAll();
        notifier.sent.clear();
        mockMvc.perform(post("/api/v1/auth/register").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"email\": \"%s\", \"password\": \"%s\", \"role\": \"CANDIDATE\"}".formatted(EMAIL, PASSWORD)))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.emailVerified").value(false));
    }

    private ResultActions verify(String token) throws Exception {
        return mockMvc.perform(post("/api/v1/auth/verify-email").contentType(MediaType.APPLICATION_JSON)
                .content("{\"token\": \"%s\"}".formatted(token)));
    }

    private MockHttpServletRequestBuilder signedIn(MockHttpServletRequestBuilder request, Account account) {
        long now = clock.instant().getEpochSecond();
        String id = account.getId().toString();
        String role = account.getRole().name();
        return request
                .header(InternalIdentityVerifier.USER_ID, id)
                .header(InternalIdentityVerifier.USER_ROLE, role)
                .header(InternalIdentityVerifier.TIMESTAMP, Long.toString(now))
                .header(InternalIdentityVerifier.SIGNATURE, identityVerifier.sign(id, role, now));
    }

    private Account account() {
        return accountRepository.findByEmail(EMAIL).orElseThrow();
    }

    private Boolean emailVerifiedClaim() throws Exception {
        String token = json(login(mockMvc, EMAIL, PASSWORD), "$.accessToken");
        return jwtService.parse(token).get(JwtService.EMAIL_VERIFIED_CLAIM, Boolean.class);
    }

    @Test
    void signUpSendsA24HourLinkAndTheTokenSaysNotVerified() throws Exception {
        assertThat(notifier.sent).singleElement().satisfies(sent -> {
            assertThat(sent.email()).isEqualTo(EMAIL);
            assertThat(sent.link()).startsWith("http://localhost:5173/verify-email?token=");
        });
        assertThat(tokenRepository.findAll().getFirst().getExpiresAt()).isEqualTo(clock.instant().plus(Duration.ofHours(24)));
        assertThat(account().isEmailVerified()).isFalse();
        assertThat(emailVerifiedClaim()).isFalse();
    }

    @Test
    void linkVerifiesOnceThenAnswers410() throws Exception {
        String token = notifier.sent.getFirst().token();

        verify(token).andExpect(status().isNoContent());

        assertThat(account().isEmailVerified()).isTrue();
        assertThat(emailVerifiedClaim()).isTrue();
        verify(token).andExpect(status().isGone())
                .andExpect(jsonPath("$.message").value(org.hamcrest.Matchers.containsString("déjà été utilisé")));
    }

    @Test
    void refreshAfterVerificationCarriesTheNewClaim() throws Exception {
        ResultActions tokens = login(mockMvc, EMAIL, PASSWORD);
        String refresh = json(tokens, "$.refreshToken");
        verify(notifier.sent.getFirst().token()).andExpect(status().isNoContent());

        String access = json(mockMvc.perform(post("/api/v1/auth/refresh").contentType(MediaType.APPLICATION_JSON)
                .content("{\"refreshToken\": \"%s\"}".formatted(refresh))).andExpect(status().isOk()), "$.accessToken");

        assertThat(jwtService.parse(access).get(JwtService.EMAIL_VERIFIED_CLAIM, Boolean.class)).isTrue();
    }

    @Test
    void expiredLinkAnswers410() throws Exception {
        String token = notifier.sent.getFirst().token();
        clock.advance(Duration.ofHours(24).plusSeconds(1));

        verify(token).andExpect(status().isGone())
                .andExpect(jsonPath("$.message").value(org.hamcrest.Matchers.containsString("expiré")));
        assertThat(account().isEmailVerified()).isFalse();
    }

    @Test
    void unknownOrMissingTokenAnswers400() throws Exception {
        verify("not-a-real-token").andExpect(status().isBadRequest());
        verify("").andExpect(status().isBadRequest());
    }

    @Test
    void signedInResendSupersedesThePreviousLink() throws Exception {
        String first = notifier.sent.getFirst().token();

        mockMvc.perform(signedIn(post("/api/v1/auth/verify-email/resend"), account()))
                .andExpect(status().isAccepted());

        assertThat(notifier.sent).hasSize(2);
        verify(first).andExpect(status().isGone());
        verify(notifier.sent.getLast().token()).andExpect(status().isNoContent());
        mockMvc.perform(signedIn(post("/api/v1/auth/verify-email/resend"), account()))
                .andExpect(status().isConflict());
    }

    @Test
    void anonymousResendNeverRevealsWhetherTheEmailExists() throws Exception {
        for (String email : new String[]{EMAIL, "nobody@example.com"}) {
            mockMvc.perform(post("/api/v1/auth/verify-email/resend").contentType(MediaType.APPLICATION_JSON)
                    .content("{\"email\": \"%s\"}".formatted(email))).andExpect(status().isAccepted());
        }
        assertThat(notifier.sent).hasSize(2).allSatisfy(sent -> assertThat(sent.email()).isEqualTo(EMAIL));

        verify(notifier.sent.getLast().token()).andExpect(status().isNoContent());
        mockMvc.perform(post("/api/v1/auth/verify-email/resend").contentType(MediaType.APPLICATION_JSON)
                .content("{\"email\": \"%s\"}".formatted(EMAIL))).andExpect(status().isAccepted());
        assertThat(notifier.sent).hasSize(2);
    }

    @Test
    void anonymousResendWithoutEmailAnswers400() throws Exception {
        mockMvc.perform(post("/api/v1/auth/verify-email/resend")).andExpect(status().isBadRequest());
        mockMvc.perform(post("/api/v1/auth/verify-email/resend").contentType(MediaType.APPLICATION_JSON)
                .content("{\"email\": \"not-an-email\"}")).andExpect(status().isBadRequest());
    }

    @Test
    void meExposesTheVerificationState() throws Exception {
        mockMvc.perform(signedIn(get("/api/v1/auth/me"), account()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.emailVerified").value(false));
    }

    @Test
    void erasedAccountLosesItsLinks() throws Exception {
        String token = notifier.sent.getFirst().token();
        UUID id = account().getId();

        erasureService.erase(id);

        assertThat(tokenRepository.count()).isZero();
        verify(token).andExpect(status().isBadRequest());
    }

    @Test
    void linkOfADisabledAccountIsRejected() throws Exception {
        Account account = account();
        account.setStatus(com.smartrecruit.auth.model.AccountStatus.DISABLED);
        accountRepository.save(account);

        verify(notifier.sent.getFirst().token()).andExpect(status().isBadRequest());
    }
}
