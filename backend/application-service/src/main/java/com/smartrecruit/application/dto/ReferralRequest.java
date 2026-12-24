package com.smartrecruit.application.dto;

import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import java.util.UUID;

/** Body of {@code POST /api/v1/applications/referrals} (BE-APP-10). */
public record ReferralRequest(
        @NotNull(message = "jobId est obligatoire") UUID jobId,
        @NotBlank(message = "L'e-mail est obligatoire") @Email(message = "L'e-mail n'est pas valide")
        @Size(max = 254, message = "L'e-mail ne doit pas dépasser 254 caractères") String email,
        @Size(max = 1000, message = "Le message ne doit pas dépasser 1000 caractères") String message) {
}
