package com.smartrecruit.job.model;

/**
 * Mirrors the {@code ContractType} enum documented in {@code DATA_MODEL.md} (§2).
 */
public enum ContractType {
    CDI,
    CDD,
    STAGE,
    ALTERNANCE,
    FREELANCE;

    /** Contracts that end: only these offers may announce a duration in months (BE-JOB-20). */
    public boolean isFixedTerm() {
        return this == CDD || this == STAGE || this == ALTERNANCE;
    }
}
