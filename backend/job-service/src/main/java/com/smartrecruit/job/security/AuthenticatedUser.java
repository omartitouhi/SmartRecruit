package com.smartrecruit.job.security;

import java.util.UUID;

/**
 * Identity extracted from the access token, available in controllers through
 * {@code @AuthenticationPrincipal AuthenticatedUser user}.
 *
 * @param id   account id ({@code sub} claim)
 * @param role {@code CANDIDATE}, {@code RECRUITER} or {@code ADMIN} ({@code DATA_MODEL.md} §2)
 * @param emailVerified {@code emailVerified} claim (BE-AUTH-08): required to apply or publish
 */
public record AuthenticatedUser(UUID id, String role, boolean emailVerified) {

    /** Message of the 403 answered to an account whose email is not verified yet (BE-AUTH-08). */
    public static final String EMAIL_NOT_VERIFIED =
            "Veuillez d'abord confirmer votre adresse e-mail (lien reçu par e-mail, ou renvoyez-le depuis votre espace).";

    /** Somebody without an account reading a published offer (BE-JOB-08): no right beyond that. */
    private static final AuthenticatedUser VISITOR = new AuthenticatedUser(new UUID(0, 0), "VISITOR", false);

    /** @param user null when the request carries no identity, on the endpoints open to visitors */
    public static AuthenticatedUser orVisitor(AuthenticatedUser user) {
        return user == null ? VISITOR : user;
    }

    public AuthenticatedUser(UUID id, String role) {
        this(id, role, true);
    }
}
