package com.smartrecruit.auth.gdpr;

import com.smartrecruit.auth.mail.EmailSender;
import com.smartrecruit.auth.mail.EmailTemplates;
import com.smartrecruit.auth.model.Account;
import com.smartrecruit.auth.model.AccountStatus;
import com.smartrecruit.auth.model.Role;
import com.smartrecruit.auth.repository.AccountRepository;
import com.smartrecruit.auth.service.AccountErasureService;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.UUID;

/**
 * Automatic GDPR purge of inactive candidate accounts (BE-SEC-06). Each run:
 * <ol>
 *     <li>starts the inactivity cycle now for accounts created before the activity tracking (never purged
 *     right after deployment);</li>
 *     <li>sends the "vos données seront supprimées dans 30 jours" email once to candidates inactive for
 *     {@code retentionMonths - 1} months ({@code inactivityWarnedAt});</li>
 *     <li>erases candidates inactive for {@code retentionMonths} months and warned at least {@code notice}
 *     ago, through the right-to-be-forgotten flow of user-service (BE-USER-04 / BE-SEC-02), which audits
 *     {@code ACCOUNT_PURGED_INACTIVE}; the account is then anonymized here.</li>
 * </ol>
 * Only {@code ACTIVE} {@code CANDIDATE} accounts are concerned: recruiters and admins never, and an account
 * suspended by an admin keeps its data until the admin decides. Signing in again or refreshing a session
 * clears the warning ({@link Account#markActive}). Idempotent and safe on several replicas: the warning is
 * claimed by a conditional update, the erasure is idempotent everywhere. A failed erasure is logged and
 * retried by the next run, the account staying eligible.
 */
@Slf4j
@Service
public class InactiveAccountPurgeService {

    public record RunReport(int initialized, int warned, int purged, int failed) {
    }

    private final AccountRepository accountRepository;
    private final AccountErasureService erasureService;
    private final InactiveCandidatePurgeClient purgeClient;
    private final EmailSender emailSender;
    private final GdprRetentionProperties properties;
    private final TransactionTemplate transactionTemplate;
    private final Clock clock;

    public InactiveAccountPurgeService(AccountRepository accountRepository, AccountErasureService erasureService,
                                       InactiveCandidatePurgeClient purgeClient, EmailSender emailSender,
                                       GdprRetentionProperties properties, TransactionTemplate transactionTemplate,
                                       Clock clock) {
        this.accountRepository = accountRepository;
        this.erasureService = erasureService;
        this.purgeClient = purgeClient;
        this.emailSender = emailSender;
        this.properties = properties;
        this.transactionTemplate = transactionTemplate;
        this.clock = clock;
    }

    public RunReport run() {
        Instant now = clock.instant();
        Integer initialized = transactionTemplate.execute(status -> accountRepository.initializeMissingActivity(now));
        int warned = sendWarnings(now);
        int purged = 0;
        int failed = 0;
        Instant inactiveBefore = monthsBefore(now, properties.retentionMonths());
        Instant warnedBefore = now.minus(properties.notice());
        for (UUID id : accountRepository.findIdsToPurge(Role.CANDIDATE, AccountStatus.ACTIVE, inactiveBefore, warnedBefore)) {
            if (purge(id)) {
                purged++;
            } else {
                failed++;
            }
        }
        RunReport report = new RunReport(initialized == null ? 0 : initialized, warned, purged, failed);
        if (report.warned() + report.purged() + report.failed() > 0) {
            log.info("RGPD : purge des comptes inactifs — {} avertissement(s), {} compte(s) supprimé(s), {} échec(s)",
                    warned, purged, failed);
        }
        return report;
    }

    private int sendWarnings(Instant now) {
        Instant warnBefore = monthsBefore(now, properties.warningMonths());
        long noticeDays = properties.notice().toDays();
        String loginLink = emailSender.properties().link("/login");
        int warned = 0;
        for (UUID id : accountRepository.findIdsToWarn(Role.CANDIDATE, AccountStatus.ACTIVE, warnBefore)) {
            Boolean sent = transactionTemplate.execute(status -> {
                if (accountRepository.claimWarning(id, Role.CANDIDATE, AccountStatus.ACTIVE, warnBefore, now) != 1) {
                    return false;
                }
                accountRepository.findById(id).ifPresent(account -> emailSender.send(account.getEmail(),
                        EmailTemplates.inactivityWarningSubject(),
                        EmailTemplates.inactivityWarningBody(loginLink, properties.warningMonths(), noticeDays)));
                return true;
            });
            if (Boolean.TRUE.equals(sent)) {
                log.info("RGPD : compte candidat {} averti de la suppression pour inactivité", id);
                warned++;
            }
        }
        return warned;
    }

    private boolean purge(UUID id) {
        try {
            purgeClient.purge(id);
            erasureService.erase(id);
            log.info("RGPD : compte candidat {} supprimé pour inactivité", id);
            return true;
        } catch (RuntimeException e) {
            log.warn("RGPD : suppression pour inactivité du compte {} en échec, nouvel essai au prochain passage : {}",
                    id, e.getMessage());
            return false;
        }
    }

    private static Instant monthsBefore(Instant now, int months) {
        return now.atZone(ZoneOffset.UTC).minusMonths(months).toInstant();
    }
}
