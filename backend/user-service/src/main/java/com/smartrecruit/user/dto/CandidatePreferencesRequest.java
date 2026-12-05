package com.smartrecruit.user.dto;

import com.smartrecruit.user.model.Availability;
import com.smartrecruit.user.model.ContractType;
import com.smartrecruit.user.model.WorkMode;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import java.time.LocalDate;
import java.util.List;

/**
 * Body of {@code PUT /api/v1/users/candidates/me/preferences} (BE-USER-13): what the candidate is looking
 * for and when they can start. Replaces the stored preferences as a whole; absent lists mean "none".
 */
public record CandidatePreferencesRequest(
        @Size(max = 10, message = "10 intitulés de poste maximum")
        List<@NotBlank(message = "Un intitulé de poste ne peut pas être vide")
        @Size(max = 100, message = "Un intitulé de poste ne doit pas dépasser 100 caractères") String> targetTitles,

        @Size(max = 5, message = "5 types de contrat maximum")
        List<@NotNull(message = "Type de contrat invalide") ContractType> contractTypes,

        @Min(value = 0, message = "Le salaire attendu ne peut pas être négatif")
        @Max(value = 1_000_000, message = "Le salaire attendu ne doit pas dépasser 1 000 000")
        Integer expectedSalary,

        @Size(max = 3, message = "3 modes de travail maximum")
        List<@NotNull(message = "Mode de travail invalide") WorkMode> remote,

        @Size(max = 10, message = "10 villes maximum")
        List<@NotBlank(message = "Une ville ne peut pas être vide")
        @Size(max = 100, message = "Une ville ne doit pas dépasser 100 caractères") String> locations,

        Boolean willingToRelocate,

        Availability availability,

        LocalDate availableFrom,

        @Min(value = 0, message = "Le préavis ne peut pas être négatif")
        @Max(value = 52, message = "Le préavis ne doit pas dépasser 52 semaines")
        Integer noticePeriodWeeks
) {
}
