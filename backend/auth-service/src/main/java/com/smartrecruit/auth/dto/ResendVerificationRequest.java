package com.smartrecruit.auth.dto;

import jakarta.validation.constraints.Email;

/**
 * Body of {@code POST /api/v1/auth/verify-email/resend} (BE-AUTH-08). {@code email} is only read when
 * the caller is not signed in; a signed-in caller always gets the link for their own account.
 */
public record ResendVerificationRequest(
        @Email(message = "L'email n'est pas valide")
        String email
) {
}
