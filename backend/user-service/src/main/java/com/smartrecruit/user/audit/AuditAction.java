package com.smartrecruit.user.audit;

/**
 * Audit actions emitted by user-service (subset of the actions listed in API_CONTRACTS.md section 5).
 */
public enum AuditAction {
    PROFILE_VIEWED, CV_VIEWED,
    /** BE-COMP-05: actor = the owner, resource = the ACCOUNT of the member. */
    COMPANY_MEMBER_ROLE_CHANGED, COMPANY_MEMBER_REMOVED,
    /** BE-SUB-01 / BE-API-01: actor = the owner, resource = the COMPANY. */
    COMPANY_PLAN_CHANGED, API_KEY_CREATED, API_KEY_REVOKED,
    /** A candidate downloaded the export of their personal data (BE-USER-05); actor = resource = the candidate. */
    PERSONAL_DATA_EXPORTED,
    /**
     * A candidate account was erased after the retention period without sign-in (BE-SEC-06); actor = SYSTEM
     * ({@link AuditEmitter#SYSTEM_ACTOR}), resource = the candidate.
     */
    ACCOUNT_PURGED_INACTIVE
}
