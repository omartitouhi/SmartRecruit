package com.smartrecruit.auth.dto;

import com.smartrecruit.auth.gdpr.GdprRetentionProperties;

/**
 * Body of {@code GET /api/v1/auth/admin/gdpr/retention} (BE-SEC-06): the configured retention, read-only.
 *
 * @param retentionMonths months without sign-in before a candidate's data is erased
 * @param warningMonths   months without sign-in before the warning email
 * @param noticeDays      minimum days between the warning and the erasure
 * @param purgeEnabled    whether the daily job runs
 * @param purgeCron       when it runs (Spring cron expression)
 */
public record GdprRetentionResponse(int retentionMonths, int warningMonths, long noticeDays, boolean purgeEnabled,
                                    String purgeCron) {

    public static GdprRetentionResponse from(GdprRetentionProperties properties) {
        return new GdprRetentionResponse(properties.retentionMonths(), properties.warningMonths(),
                properties.notice().toDays(), properties.enabled(), properties.purgeCron());
    }
}
