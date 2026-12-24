package com.smartrecruit.job.config;

import com.smartrecruit.job.service.JobExpiryService;
import com.smartrecruit.job.service.JobService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Configuration;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.Scheduled;

/**
 * Closes, publishes (BE-JOB-14) and warns about offers: runs {@link JobExpiryService} at start-up and then every {@code jobs.expiry.interval} (default 5 min)
 * — EXT-JOB-01. Disabled with {@code jobs.expiry.enabled=false} (tests call the service directly).
 */
@Slf4j
@Configuration
@EnableScheduling
@ConditionalOnProperty(prefix = "jobs.expiry", name = "enabled", havingValue = "true", matchIfMissing = true)
@RequiredArgsConstructor
public class JobExpiryScheduler {

    private final JobExpiryService expiryService;
    private final JobService jobService;

    @Scheduled(initialDelayString = "${jobs.expiry.initial-delay:30s}", fixedDelayString = "${jobs.expiry.interval:5m}")
    public void closeExpiredOffers() {
        attempt("Clôture", expiryService::closeExpiredOffers);
        attempt("Publication", jobService::publishDue);
        attempt("Rappel d'échéance", expiryService::warnBeforeExpiry);
    }

    /** One step failing (database, user-service) does not prevent the others. */
    private static void attempt(String step, Runnable action) {
        try {
            action.run();
        } catch (RuntimeException e) {
            log.warn("{} automatique des offres : échec, nouvel essai au prochain passage : {}", step, e.getMessage());
        }
    }
}
