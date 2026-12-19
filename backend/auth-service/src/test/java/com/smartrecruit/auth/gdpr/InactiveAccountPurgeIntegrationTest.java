package com.smartrecruit.auth.gdpr;

import com.smartrecruit.auth.mail.EmailSender;
import com.smartrecruit.auth.mail.MailDeliveryProperties;
import com.smartrecruit.auth.model.Account;
import com.smartrecruit.auth.model.AccountStatus;
import com.smartrecruit.auth.model.Role;
import com.smartrecruit.auth.repository.AccountRepository;
import com.smartrecruit.auth.repository.EmailVerificationTokenRepository;
import com.smartrecruit.auth.repository.PasswordResetTokenRepository;
import com.smartrecruit.auth.repository.RefreshTokenRepository;
import com.smartrecruit.auth.security.InternalIdentityVerifier;
import com.smartrecruit.auth.support.MutableClock;
import com.smartrecruit.auth.support.MutableClockConfig;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.web.client.RestClientException;

import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.UUID;

import static com.smartrecruit.auth.support.AuthTestHelper.json;
import static com.smartrecruit.auth.support.AuthTestHelper.login;
import static com.smartrecruit.auth.support.AuthTestHelper.register;
import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.contains;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.clearInvocations;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.reset;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * BE-SEC-06 — automatic purge of inactive candidate accounts, with a fixed clock: warning at 23 months,
 * erasure at 24 months once warned 30 days earlier.
 */
@SpringBootTest
@AutoConfigureMockMvc
@Import(MutableClockConfig.class)
class InactiveAccountPurgeIntegrationTest {

    private static final String CANDIDATE = "alice@example.com";
    private static final String RECRUITER = "bob@example.com";
    private static final String PASSWORD = "Secret123!";
    /** January 1st 2026: 23 months later is 2027-12-01, 24 months later is 2028-01-01 (31 days apart). */
    private static final Instant T0 = Instant.parse("2026-01-01T03:30:00Z");

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private AccountRepository accountRepository;

    @Autowired
    private RefreshTokenRepository refreshTokenRepository;

    @Autowired
    private PasswordResetTokenRepository resetTokenRepository;

    @Autowired
    private EmailVerificationTokenRepository verificationTokenRepository;

    @Autowired
    private InternalIdentityVerifier verifier;

    @Autowired
    private InactiveAccountPurgeService purgeService;

    @Autowired
    private MutableClock clock;

    @MockitoBean
    private InactiveCandidatePurgeClient purgeClient;

    @MockitoBean
    private EmailSender emailSender;

    private UUID candidateId;

    @BeforeEach
    void setUp() throws Exception {
        reset(purgeClient, emailSender);
        when(emailSender.properties()).thenReturn(new MailDeliveryProperties(true, "from@test", "http://localhost:5173"));
        resetTokenRepository.deleteAll();
        verificationTokenRepository.deleteAll();
        refreshTokenRepository.deleteAll();
        accountRepository.deleteAll();
        clock.set(T0);
        candidateId = registerInactiveSince(CANDIDATE, "CANDIDATE", T0);
    }

    private UUID registerInactiveSince(String email, String role, Instant lastActivity) throws Exception {
        register(mockMvc, email, PASSWORD, role);
        Account account = accountRepository.findByEmail(email).orElseThrow();
        account.setEmailVerified(true);
        account.setLastActivityAt(lastActivity);
        accountRepository.save(account);
        return account.getId();
    }

    private void at(int months, int days) {
        clock.set(T0.atZone(ZoneOffset.UTC).plusMonths(months).plusDays(days).toInstant());
    }

    private Account candidate() {
        return accountRepository.findById(candidateId).orElseThrow();
    }

    private void verifyWarningsSent(int count) {
        verify(emailSender, times(count)).send(eq(CANDIDATE), contains("30 jours"), contains("http://localhost:5173/login"));
    }

    @Test
    void accountsCreatedBeforeTheFeatureStartTheirCycleAtTheFirstRun() {
        Account legacy = candidate();
        legacy.setLastActivityAt(null);
        accountRepository.save(legacy);
        at(30, 0);

        InactiveAccountPurgeService.RunReport report = purgeService.run();

        assertThat(report.initialized()).isEqualTo(1);
        assertThat(candidate().getLastActivityAt()).isEqualTo(clock.instant());
        assertThat(report.warned()).isZero();
        assertThat(report.purged()).isZero();
        verify(emailSender, never()).send(anyString(), contains("30 jours"), anyString());
        verify(purgeClient, never()).purge(any());
    }

    @Test
    void warningIsSentOnceAfter23MonthsOfInactivity() {
        at(23, -1);
        assertThat(purgeService.run().warned()).isZero();
        verifyWarningsSent(0);

        at(23, 0);
        assertThat(purgeService.run().warned()).isEqualTo(1);
        verifyWarningsSent(1);
        assertThat(candidate().getInactivityWarnedAt()).isEqualTo(clock.instant());

        at(23, 10);
        assertThat(purgeService.run().warned()).isZero();
        verifyWarningsSent(1);
        verify(purgeClient, never()).purge(any());
    }

    @Test
    void candidateIsErasedAfter24MonthsOnceWarned() {
        at(23, 0);
        purgeService.run();

        at(24, -1);
        assertThat(purgeService.run().purged()).isZero();
        verify(purgeClient, never()).purge(any());

        at(24, 0);
        InactiveAccountPurgeService.RunReport report = purgeService.run();

        assertThat(report.purged()).isEqualTo(1);
        verify(purgeClient).purge(candidateId);
        Account erased = candidate();
        assertThat(erased.getStatus()).isEqualTo(AccountStatus.DELETED);
        assertThat(erased.getEmail()).endsWith("@deleted.invalid");

        at(25, 0);
        assertThat(purgeService.run().purged()).isZero();
        verify(purgeClient, times(1)).purge(candidateId);
    }

    @Test
    void erasureWaits30DaysAfterALateWarning() {
        // the job did not run for months: the candidate is past 24 months but was never warned
        at(26, 0);
        InactiveAccountPurgeService.RunReport first = purgeService.run();
        assertThat(first.warned()).isEqualTo(1);
        assertThat(first.purged()).isZero();

        clock.advance(Duration.ofDays(29));
        assertThat(purgeService.run().purged()).isZero();
        verify(purgeClient, never()).purge(any());

        clock.advance(Duration.ofDays(1));
        assertThat(purgeService.run().purged()).isEqualTo(1);
        verify(purgeClient).purge(candidateId);
    }

    @Test
    void signingInAgainResetsTheCycle() throws Exception {
        at(23, 0);
        purgeService.run();
        at(23, 15);

        login(mockMvc, CANDIDATE, PASSWORD).andExpect(status().isOk());

        Account active = candidate();
        assertThat(active.getInactivityWarnedAt()).isNull();
        assertThat(active.getLastActivityAt()).isEqualTo(clock.instant());
        at(24, 0);
        InactiveAccountPurgeService.RunReport report = purgeService.run();
        assertThat(report.warned()).isZero();
        assertThat(report.purged()).isZero();
        verify(purgeClient, never()).purge(any());
        assertThat(candidate().getStatus()).isEqualTo(AccountStatus.ACTIVE);
    }

    @Test
    void refreshingTheSessionResetsTheCycleToo() throws Exception {
        String refreshToken = json(login(mockMvc, CANDIDATE, PASSWORD), "$.refreshToken");
        Account account = candidate();
        account.setLastActivityAt(T0);
        account.setInactivityWarnedAt(T0);
        accountRepository.save(account);
        clock.advance(Duration.ofDays(1));

        mockMvc.perform(post("/api/v1/auth/refresh").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"refreshToken\": \"" + refreshToken + "\"}"))
                .andExpect(status().isOk());

        assertThat(candidate().getInactivityWarnedAt()).isNull();
        assertThat(candidate().getLastActivityAt()).isEqualTo(clock.instant());
    }

    @Test
    void recruitersAdminsAndSuspendedCandidatesAreNeverPurged() throws Exception {
        UUID recruiterId = registerInactiveSince(RECRUITER, "RECRUITER", T0);
        Account admin = accountRepository.save(Account.builder().email("root@example.com").passwordHash("x")
                .role(Role.ADMIN).status(AccountStatus.ACTIVE).build());
        admin.setLastActivityAt(T0);
        accountRepository.save(admin);
        Account suspended = candidate();
        suspended.setStatus(AccountStatus.DISABLED);
        accountRepository.save(suspended);

        at(23, 0);
        purgeService.run();
        at(30, 0);
        InactiveAccountPurgeService.RunReport report = purgeService.run();

        assertThat(report.warned()).isZero();
        assertThat(report.purged()).isZero();
        verify(emailSender, never()).send(anyString(), contains("30 jours"), anyString());
        verify(purgeClient, never()).purge(any());
        assertThat(accountRepository.findById(recruiterId).orElseThrow().getStatus()).isEqualTo(AccountStatus.ACTIVE);
        assertThat(accountRepository.findById(admin.getId()).orElseThrow().getStatus()).isEqualTo(AccountStatus.ACTIVE);
    }

    @Test
    void failedErasureIsRetriedAtTheNextRun() {
        at(23, 0);
        purgeService.run();
        doThrow(new RestClientException("user-service indisponible")).when(purgeClient).purge(candidateId);

        at(24, 0);
        InactiveAccountPurgeService.RunReport failed = purgeService.run();

        assertThat(failed.failed()).isEqualTo(1);
        assertThat(failed.purged()).isZero();
        assertThat(candidate().getStatus()).isEqualTo(AccountStatus.ACTIVE);

        reset(purgeClient);
        clearInvocations(emailSender);
        at(24, 1);
        InactiveAccountPurgeService.RunReport retried = purgeService.run();

        assertThat(retried.purged()).isEqualTo(1);
        assertThat(retried.failed()).isZero();
        assertThat(candidate().getStatus()).isEqualTo(AccountStatus.DELETED);
        verify(emailSender, never()).send(anyString(), contains("30 jours"), anyString());
    }

    private ResultActions retention(String role) throws Exception {
        String userId = UUID.randomUUID().toString();
        long now = clock.instant().getEpochSecond();
        return mockMvc.perform(get("/api/v1/auth/admin/gdpr/retention")
                .header(InternalIdentityVerifier.USER_ID, userId)
                .header(InternalIdentityVerifier.USER_ROLE, role)
                .header(InternalIdentityVerifier.TIMESTAMP, Long.toString(now))
                .header(InternalIdentityVerifier.SIGNATURE, verifier.sign(userId, role, now)));
    }

    @Test
    void administratorsReadTheConfiguredRetention() throws Exception {
        retention("ADMIN").andExpect(status().isOk())
                .andExpect(jsonPath("$.retentionMonths").value(24))
                .andExpect(jsonPath("$.warningMonths").value(23))
                .andExpect(jsonPath("$.noticeDays").value(30))
                .andExpect(jsonPath("$.purgeEnabled").value(false))
                .andExpect(jsonPath("$.purgeCron").value("0 30 3 * * *"));
        retention("CANDIDATE").andExpect(status().isForbidden());
        retention("RECRUITER").andExpect(status().isForbidden());
        mockMvc.perform(get("/api/v1/auth/admin/gdpr/retention")).andExpect(status().isUnauthorized());
    }
}
