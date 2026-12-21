package com.smartrecruit.application.model;

/** What a candidate rates from 1 to 5 about a company after its recruitment process (BE-COMP-06). */
public enum ReviewCriterion {
    PROCESS("Déroulement du recrutement"),
    COMMUNICATION("Communication"),
    TRANSPARENCY("Transparence sur le poste"),
    WELCOME("Accueil et respect");

    private final String label;

    ReviewCriterion(String label) {
        this.label = label;
    }

    public String label() {
        return label;
    }
}
