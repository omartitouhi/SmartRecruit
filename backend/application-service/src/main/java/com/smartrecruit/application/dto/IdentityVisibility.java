package com.smartrecruit.application.dto;

/** Answer of {@code GET /internal/v1/applications/identity} (BE-APP-09): true while a company must not know the candidate. */
public record IdentityVisibility(boolean hidden) {
}
