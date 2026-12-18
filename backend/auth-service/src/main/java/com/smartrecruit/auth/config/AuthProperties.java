package com.smartrecruit.auth.config;

import org.springframework.boot.context.properties.ConfigurationProperties;

import java.time.Duration;

/**
 * Tunables of the authentication module, bound from the {@code auth.*} keys of application.yml.
 */
@ConfigurationProperties(prefix = "auth")
public record AuthProperties(Jwt jwt, Lockout lockout, PasswordReset passwordReset,
                             EmailVerification emailVerification, BootstrapAdmin bootstrapAdmin) {

    public AuthProperties {
        if (emailVerification == null) {
            emailVerification = new EmailVerification(true, null, null);
        }
    }

    /**
     * @param secret              HMAC key used to sign access tokens (>= 32 bytes)
     * @param accessTokenTtl      lifetime of the access JWT
     * @param refreshTokenTtl     lifetime of the opaque refresh token
     */
    public record Jwt(String secret, Duration accessTokenTtl, Duration refreshTokenTtl) {
    }

    /**
     * Brute-force protection on a single account (BE-AUTH-02).
     *
     * @param maxAttempts failed logins allowed inside {@code window} before locking
     * @param window      sliding window in which failures are counted
     * @param duration    how long the account stays locked
     */
    public record Lockout(int maxAttempts, Duration window, Duration duration) {
    }

    /**
     * @param tokenTtl    validity of a reset link (BE-AUTH-06)
     * @param linkBaseUrl frontend page receiving the token as {@code ?token=...}
     */
    public record PasswordReset(Duration tokenTtl, String linkBaseUrl) {
    }

    /**
     * Email verification at sign-up (BE-AUTH-08).
     *
     * @param required    {@code false}: new accounts are created already verified (environments without SMTP)
     * @param tokenTtl    validity of a verification link (24 hours by default)
     * @param linkBaseUrl frontend page receiving the token as {@code ?token=...}
     */
    public record EmailVerification(boolean required, Duration tokenTtl, String linkBaseUrl) {

        public EmailVerification {
            tokenTtl = tokenTtl == null ? Duration.ofHours(24) : tokenTtl;
            linkBaseUrl = linkBaseUrl == null ? "http://localhost:5173/verify-email" : linkBaseUrl;
        }
    }

    /**
     * First administrator, created at startup when both values are set and no account has that email.
     * Both are optional (blank means disabled).
     */
    public record BootstrapAdmin(String email, String password) {
    }
}
