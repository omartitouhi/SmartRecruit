package com.smartrecruit.application.fairness;

import java.time.Instant;
import java.util.List;

/**
 * Scores and outcomes of the candidates by group (BE-FAIR-02). Only counts and averages: no group smaller than
 * {@code minGroupSize} candidates is shown.
 *
 * @param averageScore null without any score
 */
public record FairnessReport(int applications, int scored, Double averageScore, int minGroupSize, List<Dimension> dimensions,
                             List<Engine> engines, Reviews humanReviews) {

    public enum Measure {
        /** Average score, out of 100. */
        SCORE,
        /** Share of the applications that reached an interview, in %. */
        INTERVIEW,
        /** Share of the decided applications that were accepted, in %. */
        ACCEPTANCE
    }

    public enum Level {
        /** Large gap, but too few candidates to rule out chance. */
        WATCH,
        /** Large gap that chance alone hardly explains. */
        ALERT
    }

    /**
     * @param usedByScore        the score takes this criterion into account, so a gap is partly expected
     * @param hiddenApplications applications of the groups too small to be shown
     * @param unknownApplications applications whose candidate did not fill this in, or deleted their account
     */
    public record Dimension(String key, boolean usedByScore, List<Group> groups, int hiddenApplications,
                            int unknownApplications, List<Gap> gaps) {
    }

    /** A measure is null when it rests on fewer than {@code minGroupSize} candidates. */
    public record Group(String key, int applications, int candidates, Double averageScore, Double interviewRate,
                        Double acceptanceRate) {
    }

    /** {@code group} is behind {@code reference}, the group with the best value. */
    public record Gap(Measure measure, String group, double value, String reference, double referenceValue, Level level) {
    }

    /** {@code engine} null: score computed before the engine was recorded. */
    public record Engine(String engine, String model, int scores, double averageScore, Instant firstAt, Instant lastAt) {
    }

    /** {@code changed}: answered with something else than a confirmation; {@code averageAnswerDays} null without an answer. */
    public record Reviews(long pending, long answered, long changed, Double averageAnswerDays) {
    }
}
