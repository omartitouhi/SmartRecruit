package com.smartrecruit.job.model;

import java.util.List;
import java.util.UUID;

/**
 * Question a candidate answers when applying (BE-JOB-09).
 *
 * @param options        choices of a CHOICE question, empty otherwise
 * @param expectedAnswer YES, NO or one of the options: any other answer puts the application out of criteria. Null
 *                       when every answer is fine, always null for a TEXT question; never shown to candidates
 */
public record ScreeningQuestion(UUID id, String text, Type type, List<String> options, boolean required,
                                String expectedAnswer) {

    public enum Type {
        YES_NO, CHOICE, TEXT
    }

    public ScreeningQuestion withoutExpectedAnswer() {
        return new ScreeningQuestion(id, text, type, options, required, null);
    }
}
