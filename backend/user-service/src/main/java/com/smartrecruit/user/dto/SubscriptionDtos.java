package com.smartrecruit.user.dto;

import com.smartrecruit.user.model.ApiKey;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

import java.time.Instant;
import java.util.UUID;

/** Subscription and API keys of a company (BE-SUB-01, BE-API-01). */
public final class SubscriptionDtos {

    private SubscriptionDtos() {
    }

    public record PlanRequest(
            @NotNull(message = "L'offre est obligatoire") @Pattern(regexp = "FREE|PREMIUM", message = "FREE ou PREMIUM") String plan) {
    }

    public record ApiKeyRequest(@NotBlank(message = "Le nom est obligatoire") @Size(max = 100) String name) {
    }

    /** {@code key}: the key itself, only in the answer to its creation. */
    public record ApiKeyResponse(UUID id, String name, String prefix, Instant createdAt, Instant lastUsedAt, String key) {

        public static ApiKeyResponse of(ApiKey key, String rawKey) {
            return new ApiKeyResponse(key.getId(), key.getName(), key.getPrefix(), key.getCreatedAt(), key.getLastUsedAt(), rawKey);
        }
    }

    /** Company a valid key belongs to, for the api-gateway. */
    public record KeyOwner(UUID companyId) {
    }
}
