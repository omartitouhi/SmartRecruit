package com.smartrecruit.application.model;

import java.time.Instant;
import java.util.UUID;

/** One time slot proposed for an interview (BE-INT-01); the candidate confirms it by {@code id} (BE-INT-02). */
public record InterviewSlot(UUID id, Instant startsAt) {
}
