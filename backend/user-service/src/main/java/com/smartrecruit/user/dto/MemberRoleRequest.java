package com.smartrecruit.user.dto;

import com.smartrecruit.user.model.CompanyRole;
import jakarta.validation.constraints.NotNull;

/** Body of {@code PATCH /api/v1/users/companies/{id}/members/{accountId}} (BE-COMP-05). */
public record MemberRoleRequest(@NotNull(message = "Le rôle est obligatoire") CompanyRole role) {
}
