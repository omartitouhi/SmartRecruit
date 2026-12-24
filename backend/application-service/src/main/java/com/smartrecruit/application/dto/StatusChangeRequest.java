package com.smartrecruit.application.dto;

import com.smartrecruit.application.model.ApplicationStatus;
import com.smartrecruit.application.model.RejectionReason;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Size;

import java.util.UUID;

/**
 * Body of {@code PATCH /api/v1/applications/{id}/status} (BE-APP-04). {@code message} explains the decision to
 * the candidate (EXT-APP-01); {@code interview} is only accepted when moving to INTERVIEW (EXT-APP-02);
 * {@code rejectionReason} only when moving to REJECTED (BE-APP-08). {@code stageId} (BE-PIPE-02) names a stage of the
 * pipeline; its phase gives the status, which is then optional. One of the two is required.
 */
public record StatusChangeRequest(
        ApplicationStatus status,
        UUID stageId,
        @Size(max = 2000, message = "Le message ne doit pas dépasser 2000 caractères") String message,
        @Valid InterviewRequest interview,
        RejectionReason rejectionReason) {
}
