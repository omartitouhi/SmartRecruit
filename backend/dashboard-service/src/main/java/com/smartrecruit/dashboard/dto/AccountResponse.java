package com.smartrecruit.dashboard.dto;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;

import java.time.Instant;
import java.util.UUID;

/**
 * Account as returned by auth-service ({@code role} and {@code status} stay plain strings).
 * {@code emailVerified} (BE-AUTH-08) is null when an older auth-service does not send it.
 */
@JsonIgnoreProperties(ignoreUnknown = true)
public record AccountResponse(UUID id, String email, String role, String status, Boolean emailVerified,
                              Instant createdAt, Instant updatedAt) {
}
