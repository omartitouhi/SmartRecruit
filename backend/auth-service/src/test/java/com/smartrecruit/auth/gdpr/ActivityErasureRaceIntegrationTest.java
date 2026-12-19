package com.smartrecruit.auth.gdpr;

import com.smartrecruit.auth.model.Account;
import com.smartrecruit.auth.model.AccountStatus;
import com.smartrecruit.auth.repository.AccountRepository;
import com.smartrecruit.auth.repository.PasswordResetTokenRepository;
import com.smartrecruit.auth.repository.RefreshTokenRepository;
import com.smartrecruit.auth.service.AccountErasureService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionTemplate;

import java.time.Instant;
import java.util.UUID;

import static com.smartrecruit.auth.support.AuthTestHelper.register;
import static org.assertj.core.api.Assertions.assertThat;

/**
 * BE-SEC-06 / BE-SEC-02: a sign-in that loaded the account just before the right to be forgotten committed must
 * not write the old email or status back when it records the activity.
 */
@SpringBootTest
@AutoConfigureMockMvc
class ActivityErasureRaceIntegrationTest {

    private static final String EMAIL = "race@example.com";

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private AccountRepository accountRepository;

    @Autowired
    private RefreshTokenRepository refreshTokenRepository;

    @Autowired
    private PasswordResetTokenRepository resetTokenRepository;

    @Autowired
    private AccountErasureService erasureService;

    @Autowired
    private PlatformTransactionManager transactionManager;

    private UUID accountId;

    @BeforeEach
    void setUp() throws Exception {
        resetTokenRepository.deleteAll();
        refreshTokenRepository.deleteAll();
        accountRepository.deleteAll();
        register(mockMvc, EMAIL, "Secret123!", "CANDIDATE");
        accountId = accountRepository.findByEmail(EMAIL).orElseThrow().getId();
    }

    @Test
    void activityRecordedAfterAConcurrentErasureKeepsTheAccountErased() {
        TransactionTemplate signIn = new TransactionTemplate(transactionManager);
        TransactionTemplate erasure = new TransactionTemplate(transactionManager);
        erasure.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);

        signIn.executeWithoutResult(status -> {
            Account loaded = accountRepository.findByEmail(EMAIL).orElseThrow();
            erasure.executeWithoutResult(inner -> erasureService.erase(accountId));
            loaded.setFailedLoginAttempts(2); // a reset of failed attempts dirties the entity: only that column may be written
            accountRepository.recordActivity(loaded.getId(), AccountStatus.ACTIVE, Instant.now());
        });

        Account stored = accountRepository.findById(accountId).orElseThrow();
        assertThat(stored.getStatus()).isEqualTo(AccountStatus.DELETED);
        assertThat(stored.getEmail()).isNotEqualTo(EMAIL);
        assertThat(accountRepository.findByEmail(EMAIL)).isEmpty();
    }

    @Test
    void activityIsRecordedForAnActiveAccount() {
        Instant now = Instant.parse("2026-12-19T10:00:00Z");
        Integer updated = new TransactionTemplate(transactionManager)
                .execute(status -> accountRepository.recordActivity(accountId, AccountStatus.ACTIVE, now));
        assertThat(updated).isEqualTo(1);
        assertThat(accountRepository.findById(accountId).orElseThrow().getLastActivityAt()).isEqualTo(now);
    }
}
