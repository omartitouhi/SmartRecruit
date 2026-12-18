package com.smartrecruit.auth.gdpr;

import org.springframework.boot.context.properties.ConfigurationProperties;

import java.time.Duration;

/**
 * Automatic purge of inactive candidate accounts (BE-SEC-06), bound from {@code gdpr.retention.*}.
 *
 * @param enabled         run the daily job ({@code GDPR_PURGE_ENABLED}); the activity tracking is always on
 * @param retentionMonths months without sign-in after which the data is erased ({@code GDPR_RETENTION_MONTHS},
 *                        24 by default); the warning email goes out one month earlier
 * @param purgeCron       when the job runs ({@code GDPR_PURGE_CRON}, Spring cron, every day at 03:30 by default)
 * @param notice          minimum delay between the warning email and the purge (30 days)
 * @param userServiceUri  base URI of user-service, which runs the right-to-be-forgotten erasure
 */
@ConfigurationProperties(prefix = "gdpr.retention")
public record GdprRetentionProperties(boolean enabled, int retentionMonths, String purgeCron, Duration notice,
                                      String userServiceUri) {

    public static final int DEFAULT_RETENTION_MONTHS = 24;

    public GdprRetentionProperties {
        retentionMonths = retentionMonths <= 0 ? DEFAULT_RETENTION_MONTHS : retentionMonths;
        if (retentionMonths < 2) {
            throw new IllegalArgumentException(
                    "gdpr.retention.retention-months doit valoir au moins 2 (avertissement un mois avant la purge)");
        }
        purgeCron = purgeCron == null || purgeCron.isBlank() ? "0 30 3 * * *" : purgeCron;
        notice = notice == null ? Duration.ofDays(30) : notice;
        userServiceUri = userServiceUri == null ? "http://localhost:8082" : userServiceUri;
    }

    /** Months of inactivity after which the warning email is sent. */
    public int warningMonths() {
        return retentionMonths - 1;
    }
}
