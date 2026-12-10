package com.smartrecruit.job.model;

/** Level shown on a skill badge, derived from the test score (BE-JOB-12). */
public enum BadgeLevel {
    INTERMEDIATE, ADVANCED, EXPERT;

    /** @param scorePercent a passing score, 0-100 */
    public static BadgeLevel of(int scorePercent) {
        if (scorePercent >= 90) {
            return EXPERT;
        }
        return scorePercent >= 75 ? ADVANCED : INTERMEDIATE;
    }
}
