package com.smartrecruit.auth.service;

import com.smartrecruit.auth.exception.ApiException;
import com.smartrecruit.auth.model.RefreshToken;
import com.smartrecruit.auth.repository.RefreshTokenRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.Instant;
import java.util.List;
import java.util.Objects;
import java.util.UUID;

/**
 * BE-AUTH-10: devices signed in to an account, one per live refresh token. A revoked session cannot be renewed any
 * more; its access token keeps working until it expires (one hour at most).
 */
@Service
@RequiredArgsConstructor
public class SessionService {

    public record Session(UUID id, String userAgent, String ip, Instant startedAt, Instant lastSeenAt, boolean current) {
    }

    private final RefreshTokenRepository tokens;
    private final Clock clock;

    /** @param currentSession null for a token issued before the sessions existed */
    @Transactional(readOnly = true)
    public List<Session> list(UUID accountId, UUID currentSession) {
        return live(accountId).stream()
                .map(t -> new Session(idOf(t), t.getUserAgent(), t.getIp(),
                        t.getSessionStartedAt() == null ? t.getCreatedAt() : t.getSessionStartedAt(), t.getCreatedAt(),
                        idOf(t).equals(currentSession)))
                .toList();
    }

    @Transactional
    public void revoke(UUID accountId, UUID sessionId) {
        List<RefreshToken> found = live(accountId).stream().filter(t -> idOf(t).equals(sessionId)).toList();
        if (found.isEmpty()) {
            throw new ApiException(HttpStatus.NOT_FOUND, "Session introuvable");
        }
        found.forEach(t -> t.setRevokedAt(clock.instant()));
    }

    /** « Déconnecter partout » : every session but the current one. */
    @Transactional
    public void revokeOthers(UUID accountId, UUID currentSession) {
        live(accountId).stream().filter(t -> !Objects.equals(idOf(t), currentSession)).forEach(t -> t.setRevokedAt(clock.instant()));
    }

    private List<RefreshToken> live(UUID accountId) {
        return tokens.findByAccountIdAndRevokedAtIsNullAndExpiresAtAfterOrderByCreatedAtDesc(accountId, clock.instant());
    }

    /** A token issued before the feature is its own session. */
    private static UUID idOf(RefreshToken token) {
        return token.getSessionId() == null ? token.getId() : token.getSessionId();
    }
}
