package com.smartrecruit.user.dto;

import jakarta.validation.constraints.NotNull;

import java.util.List;
import java.util.UUID;

/** Body of {@code PUT /api/v1/users/companies/{id}/photos/order}: every photo of the company, once (BE-COMP-15). */
public record PhotoOrderRequest(@NotNull(message = "L'ordre des photos est obligatoire") List<UUID> photoIds) {
}
