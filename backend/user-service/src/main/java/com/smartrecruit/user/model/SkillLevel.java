package com.smartrecruit.user.model;

/**
 * Self-assessed level of a candidate skill (BE-USER-10). ai-service maps it to the 1..5 scale of the
 * offers' {@code minLevel} (AI-MATCH-05): BEGINNER 2, INTERMEDIATE 3, ADVANCED 4, EXPERT 5.
 */
public enum SkillLevel {
    BEGINNER, INTERMEDIATE, ADVANCED, EXPERT
}
