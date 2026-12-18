package com.smartrecruit.application.model;

/**
 * Default criteria of the interview evaluation grid (BE-INT-03), each scored 1..5. The keys are the API contract;
 * the labels are what the recruiter reads.
 */
public enum InterviewCriterion {
    TECHNICAL_SKILLS("Compétences techniques"),
    COMMUNICATION("Communication"),
    MOTIVATION("Motivation"),
    CULTURE_FIT("Adéquation culturelle");

    private final String label;

    InterviewCriterion(String label) {
        this.label = label;
    }

    public String label() {
        return label;
    }
}
