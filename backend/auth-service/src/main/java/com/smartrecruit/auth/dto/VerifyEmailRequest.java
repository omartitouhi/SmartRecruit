package com.smartrecruit.auth.dto;

import com.smartrecruit.auth.security.RawText;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

/**
 * Body of {@code POST /api/v1/auth/verify-email} (BE-AUTH-08): the token received by email.
 */
public record VerifyEmailRequest(
        @RawText
        @NotBlank(message = "Le jeton est obligatoire")
        @Size(max = 200, message = "Le jeton n'est pas valide")
        String token
) {
}
