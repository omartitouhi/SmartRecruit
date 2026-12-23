package com.smartrecruit.application.dto;

import com.smartrecruit.application.model.InterviewMode;
import com.smartrecruit.application.model.InterviewType;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import java.time.Instant;
import java.util.List;

/** Interview slots proposed to the candidate (BE-INT-01): 1 to 5 future start times, same duration, mode and place. */
public record InterviewProposalRequest(
        @NotNull(message = "Au moins un créneau est obligatoire")
        @Size(min = 1, max = 5, message = "Proposez entre 1 et 5 créneaux") List<@NotNull Instant> slots,
        @Min(value = 15, message = "Un entretien dure au moins 15 minutes")
        @Max(value = 480, message = "Un entretien dure au plus 480 minutes") Integer durationMinutes,
        @NotNull(message = "Le mode de l'entretien est obligatoire") InterviewMode mode,
        @Size(max = 500, message = "Le lieu ou le lien ne doit pas dépasser 500 caractères") String location,
        InterviewType type) {
}
