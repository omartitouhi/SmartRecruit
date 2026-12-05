package com.smartrecruit.user.model;

/**
 * Contract types a candidate is looking for (BE-USER-13). Same values as job-service's
 * {@code ContractType} ({@code DATA_MODEL.md} §2) so preferences can be matched against offers.
 */
public enum ContractType {
    CDI,
    CDD,
    STAGE,
    ALTERNANCE,
    FREELANCE
}
