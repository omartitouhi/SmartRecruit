package com.smartrecruit.user.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

/** Body of {@code POST} and {@code PUT /api/v1/users/companies/{id}/sites} (BE-COMP-13). */
public record CompanySiteRequest(
        @NotBlank(message = "Le nom du site est obligatoire")
        @Size(max = 100, message = "Le nom ne doit pas dépasser 100 caractères")
        String name,

        @NotBlank(message = "L'adresse est obligatoire")
        @Size(max = 150, message = "L'adresse ne doit pas dépasser 150 caractères")
        String address,

        @NotBlank(message = "La ville est obligatoire")
        @Size(max = 100, message = "La ville ne doit pas dépasser 100 caractères")
        String city) {
}
