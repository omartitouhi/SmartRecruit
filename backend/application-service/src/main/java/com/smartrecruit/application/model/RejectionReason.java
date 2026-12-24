package com.smartrecruit.application.model;

/** Why an application was rejected (BE-APP-08), told to the candidate. */
public enum RejectionReason {
    SKILLS("compétences"),
    EXPERIENCE("expérience"),
    POSITION_FILLED("poste pourvu"),
    OTHER("autre");

    private final String label;

    RejectionReason(String label) {
        this.label = label;
    }

    public String label() {
        return label;
    }
}
