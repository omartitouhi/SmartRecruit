package com.smartrecruit.application.model;

import java.util.UUID;

/**
 * Answer to a screening question (BE-JOB-09) with the question as it was asked, since the offer may change.
 *
 * @param matches null when the recruiter expected no particular answer
 */
public record ScreeningAnswer(UUID questionId, String question, String answer, Boolean matches) {

    /** What the candidate may read: not whether their answer was the expected one. */
    public ScreeningAnswer withoutVerdict() {
        return new ScreeningAnswer(questionId, question, answer, null);
    }
}
