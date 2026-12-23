package com.smartrecruit.job.dto;

import com.fasterxml.jackson.annotation.JsonIgnore;
import jakarta.validation.constraints.AssertTrue;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

/** Body of {@code POST /api/v1/jobs/{id}/approval} (BE-JOB-15): a refusal needs a reason. */
public record ApprovalDecisionRequest(
        @NotNull(message = "La décision est obligatoire") Boolean approved,
        @Size(max = 500, message = "Le motif ne doit pas dépasser 500 caractères") String reason) {

    @JsonIgnore
    @AssertTrue(message = "Un refus doit être motivé")
    public boolean isRefusalExplained() {
        return !Boolean.FALSE.equals(approved) || reason != null && !reason.isBlank();
    }
}
