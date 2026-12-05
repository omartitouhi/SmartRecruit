package com.smartrecruit.user.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

/**
 * Body of {@code PUT /api/v1/users/recruiters/me} (BE-COMP-08): creates or fully replaces the profile.
 * Optional fields sent empty or absent are cleared.
 */
public record RecruiterProfileRequest(
        @NotBlank(message = "Le prénom est obligatoire")
        @Size(max = 100, message = "Le prénom ne doit pas dépasser 100 caractères")
        String firstName,

        @NotBlank(message = "Le nom est obligatoire")
        @Size(max = 100, message = "Le nom ne doit pas dépasser 100 caractères")
        String lastName,

        @Pattern(regexp = "^$|^https?://\\S+$", message = "L'URL de la photo doit commencer par http ou https")
        @Size(max = 500, message = "L'URL de la photo ne doit pas dépasser 500 caractères")
        String photoUrl,

        @Size(max = 100, message = "La fonction ne doit pas dépasser 100 caractères")
        String jobTitle,

        @Pattern(regexp = "^$|^\\+?[0-9 .()-]{6,20}$", message = "Le numéro de téléphone n'est pas valide")
        String phone,

        @Pattern(regexp = "^$|^(?i)https?://([a-z0-9-]+\\.)*linkedin\\.com(/\\S*)?$",
                message = "Le lien doit être une adresse linkedin.com")
        @Size(max = 300, message = "Le lien LinkedIn ne doit pas dépasser 300 caractères")
        String linkedinUrl,

        @Size(max = 2000, message = "La présentation ne doit pas dépasser 2000 caractères")
        String bio
) {
}
