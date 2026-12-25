package com.smartrecruit.job.service;

import java.util.UUID;

/**
 * To publish (ApplicationEventPublisher) when a technical test of a candidate (BE-JOB-11) has been
 * graded; earns a skill badge when {@code score >= minScore} (BE-JOB-12). Scores are in percent.
 */
public record TestGraded(UUID candidateId, UUID jobId, String skill, int score, int minScore) {
}
