package com.smartrecruit.auth.service;

import com.smartrecruit.auth.config.AuthProperties;
import com.smartrecruit.auth.model.Account;
import io.jsonwebtoken.Claims;
import io.jsonwebtoken.Jwts;
import io.jsonwebtoken.security.Keys;
import org.springframework.stereotype.Service;

import javax.crypto.SecretKey;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Date;
import java.util.UUID;

/**
 * Issues and parses access JWTs. Claims follow {@code DATA_MODEL.md} §1: {@code sub} = account id,
 * {@code role}, {@code emailVerified}, {@code exp}.
 */
@Service
public class JwtService {

    public static final String ROLE_CLAIM = "role";
    /** BE-AUTH-08: read by the api-gateway and forwarded to the services as a signed header. */
    public static final String EMAIL_VERIFIED_CLAIM = "emailVerified";

    private final SecretKey key;
    private final Duration accessTokenTtl;
    private final Clock clock;

    public JwtService(AuthProperties properties, Clock clock) {
        this.key = Keys.hmacShaKeyFor(properties.jwt().secret().getBytes(StandardCharsets.UTF_8));
        this.accessTokenTtl = properties.jwt().accessTokenTtl();
        this.clock = clock;
    }

    /** BE-AUTH-10: session the token comes from, read back by auth-service only. */
    public static final String SESSION_CLAIM = "sid";

    public String generateAccessToken(Account account, UUID sessionId) {
        Instant now = clock.instant();
        return Jwts.builder()
                .subject(account.getId().toString())
                .claim(ROLE_CLAIM, account.getRole().name())
                .claim(EMAIL_VERIFIED_CLAIM, account.isEmailVerified())
                .claim(SESSION_CLAIM, sessionId.toString())
                .issuedAt(Date.from(now))
                .expiration(Date.from(now.plus(accessTokenTtl)))
                .signWith(key)
                .compact();
    }

    /**
     * @throws io.jsonwebtoken.JwtException if the token is malformed, badly signed or expired
     */
    public Claims parse(String token) {
        return Jwts.parser()
                .verifyWith(key)
                .clock(() -> Date.from(clock.instant()))
                .build()
                .parseSignedClaims(token)
                .getPayload();
    }

    /** Session of an {@code Authorization} header; null when it has none (token issued before BE-AUTH-10). */
    public UUID sessionOf(String authorization) {
        try {
            String sid = parse(authorization.substring("Bearer ".length()).strip()).get(SESSION_CLAIM, String.class);
            return sid == null ? null : UUID.fromString(sid);
        } catch (RuntimeException e) {
            return null;
        }
    }

    public Duration getAccessTokenTtl() {
        return accessTokenTtl;
    }
}
