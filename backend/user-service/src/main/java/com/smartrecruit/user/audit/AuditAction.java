package com.smartrecruit.user.audit;

/**
 * Audit actions emitted by user-service (subset of the actions listed in API_CONTRACTS.md section 5).
 */
public enum AuditAction {
    PROFILE_VIEWED, CV_VIEWED,
    /** A candidate downloaded the export of their personal data (BE-USER-05); actor = resource = the candidate. */
    PERSONAL_DATA_EXPORTED
}
