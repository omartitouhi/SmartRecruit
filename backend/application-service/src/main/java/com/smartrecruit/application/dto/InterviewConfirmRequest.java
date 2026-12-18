package com.smartrecruit.application.dto;

import jakarta.validation.constraints.NotNull;

import java.util.UUID;

/** Slot chosen by the candidate among the proposed ones (BE-INT-02). */
public record InterviewConfirmRequest(@NotNull(message = "Le créneau est obligatoire") UUID slotId) {
}
