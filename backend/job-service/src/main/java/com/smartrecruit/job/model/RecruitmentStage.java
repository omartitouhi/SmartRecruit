package com.smartrecruit.job.model;

/**
 * Status of an application (application-service) during which a recruitment step takes place
 * (BE-JOB-21): the candidate's timeline derives the current step from it.
 */
public enum RecruitmentStage {
    IN_REVIEW,
    INTERVIEW,
    ACCEPTED
}
