package com.smartrecruit.application.dto;

import com.smartrecruit.application.model.PendingApplication;

import java.time.Instant;
import java.util.UUID;

/** Application waiting for a verified email (BE-APP-11). */
public record PendingApplicationResponse(UUID jobId, Instant createdAt) {

    public static PendingApplicationResponse from(PendingApplication pending) {
        return new PendingApplicationResponse(pending.getJobId(), pending.getCreatedAt());
    }
}
