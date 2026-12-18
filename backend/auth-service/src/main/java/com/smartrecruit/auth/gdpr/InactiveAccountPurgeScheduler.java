package com.smartrecruit.auth.gdpr;

import lombok.RequiredArgsConstructor;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Configuration;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/** Daily run of the inactive account purge (BE-SEC-06), {@code GDPR_PURGE_ENABLED} / {@code GDPR_PURGE_CRON}. */
@Component
@RequiredArgsConstructor
@ConditionalOnProperty(prefix = "gdpr.retention", name = "enabled", havingValue = "true")
public class InactiveAccountPurgeScheduler {

    private final InactiveAccountPurgeService purgeService;

    @Scheduled(cron = "${gdpr.retention.purge-cron:0 30 3 * * *}")
    public void purgeInactiveAccounts() {
        purgeService.run();
    }

    @Configuration
    @EnableScheduling
    @ConditionalOnProperty(prefix = "gdpr.retention", name = "enabled", havingValue = "true")
    static class Enable {
    }
}
