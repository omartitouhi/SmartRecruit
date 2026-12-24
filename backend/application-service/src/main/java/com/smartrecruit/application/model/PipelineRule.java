package com.smartrecruit.application.model;

import java.util.UUID;

/**
 * Moves an application forward by itself (BE-PIPE-04). It can only target a stage, so a candidate is never accepted nor
 * rejected without a person.
 *
 * @param message sent to the candidate with the move, optional; {@code {prenom}} and {@code {offre}} are replaced
 */
public record PipelineRule(Trigger trigger, UUID targetStageId, String message) {

    public enum Trigger {
        /** Every eliminatory question of the offer was answered as expected (BE-JOB-09). */
        SCREENING_PASSED,
        /** The technical test of the offer was passed (BE-JOB-11). */
        TEST_PASSED
    }
}
