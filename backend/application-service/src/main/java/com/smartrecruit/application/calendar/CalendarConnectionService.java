package com.smartrecruit.application.calendar;

import com.smartrecruit.application.client.AuditClient;
import com.smartrecruit.application.exception.ApiException;
import com.smartrecruit.application.service.NotificationService;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Arrays;
import java.util.Base64;
import java.util.EnumMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

/**
 * BE-INT-04: a recruiter connects Google Agenda or Outlook through the OAuth2 authorization-code flow with PKCE.
 * The {@code state} is stored bound to the recruiter and the provider, single use, valid {@link #STATE_TTL}. Tokens
 * are kept encrypted ({@link TokenCipher}); an access token about to expire is refreshed, and a refused refresh marks
 * the connection NEEDS_RECONNECT with an in-app notification.
 */
@Service
@Slf4j
public class CalendarConnectionService {

    static final Duration STATE_TTL = Duration.ofMinutes(10);
    /** An access token expiring within this margin is refreshed before use. */
    static final Duration EXPIRY_MARGIN = Duration.ofSeconds(60);
    static final String RECONNECT_NOTIFICATION = "CALENDAR_RECONNECT_REQUIRED";
    static final String SETTINGS_LINK = "/recruiter/profile";

    private final CalendarProperties properties;
    private final Map<CalendarProvider, CalendarApiClient> clients = new EnumMap<>(CalendarProvider.class);
    private final CalendarConnectionRepository connections;
    private final CalendarAuthorizationRepository authorizations;
    private final CalendarEventLinkRepository eventLinks;
    private final NotificationService notifications;
    private final AuditClient audit;
    private final Clock clock;
    private final TokenCipher cipher;
    private final SecureRandom random = new SecureRandom();

    public CalendarConnectionService(CalendarProperties properties, List<CalendarApiClient> clients,
                                     CalendarConnectionRepository connections, CalendarAuthorizationRepository authorizations,
                                     CalendarEventLinkRepository eventLinks, NotificationService notifications,
                                     AuditClient audit, Clock clock) {
        this.properties = properties;
        clients.forEach(client -> this.clients.put(client.provider(), client));
        this.connections = connections;
        this.authorizations = authorizations;
        this.eventLinks = eventLinks;
        this.notifications = notifications;
        this.audit = audit;
        this.clock = clock;
        this.cipher = new TokenCipher(properties.tokenEncryptionKey());
        if (CalendarProperties.DEV_TOKEN_KEY.equals(properties.tokenEncryptionKey()) && anyConfigured()) {
            log.warn("CALENDAR_TOKEN_ENCRYPTION_KEY is the development key: set a real one before storing real tokens");
        }
    }

    public boolean configured(CalendarProvider provider) {
        return properties.of(provider).configured();
    }

    public boolean anyConfigured() {
        return Arrays.stream(CalendarProvider.values()).anyMatch(this::configured);
    }

    /** One entry per provider, in a fixed order, even when not configured or not connected. */
    public List<CalendarConnectionResponse> connections(UUID userId) {
        Map<CalendarProvider, CalendarConnection> stored = new EnumMap<>(CalendarProvider.class);
        connections.findByUserId(userId).forEach(connection -> stored.put(connection.getProvider(), connection));
        return Arrays.stream(CalendarProvider.values()).map(provider -> response(provider, stored.get(provider))).toList();
    }

    /** @throws ApiException 503 when the provider has no OAuth client configured on the server */
    public String authorize(UUID userId, CalendarProvider provider) {
        CalendarProperties.Provider config = requireConfigured(provider);
        Instant now = clock.instant();
        authorizations.deleteExpired(now);
        String state = randomToken(32);
        String verifier = randomToken(64);
        authorizations.save(CalendarAuthorization.builder().state(state).userId(userId).provider(provider)
                .codeVerifier(verifier).expiresAt(now.plus(STATE_TTL)).build());
        return clients.get(provider).authorizationUrl(config, properties.redirectUri(provider), state, challenge(verifier));
    }

    /**
     * Exchanges the code. 400 when the state is unknown, expired, already used, or was issued to another recruiter or
     * provider; 502 when the provider refuses the code; 503 when the provider is not configured.
     */
    public CalendarConnectionResponse complete(UUID userId, CalendarProvider provider, String code, String state) {
        CalendarProperties.Provider config = requireConfigured(provider);
        Optional<CalendarAuthorization> pending = authorizations.findById(state);
        pending.ifPresent(authorizations::delete);
        CalendarAuthorization authorization = pending
                .filter(found -> found.getUserId().equals(userId) && found.getProvider() == provider
                        && found.getExpiresAt().isAfter(clock.instant()))
                .orElseThrow(() -> new ApiException(HttpStatus.BAD_REQUEST,
                        "Autorisation expirée ou invalide : relancez la connexion de l'agenda"));
        CalendarApiClient.Tokens tokens;
        try {
            tokens = clients.get(provider).exchangeCode(config, code, authorization.getCodeVerifier(),
                    properties.redirectUri(provider));
        } catch (CalendarProviderException e) {
            log.warn("Calendar {} connection of {} failed: {}", provider, userId, e.getMessage());
            throw new ApiException(HttpStatus.BAD_GATEWAY, "Connexion à " + provider.label() + " impossible, réessayez");
        }
        Instant now = clock.instant();
        CalendarConnection connection = connections.findByUserIdAndProvider(userId, provider)
                .orElseGet(() -> CalendarConnection.builder().id(UUID.randomUUID()).userId(userId).provider(provider).build());
        connection.setStatus(CalendarConnectionStatus.CONNECTED);
        connection.setAccountEmail(tokens.accountEmail());
        connection.setAccessTokenEncrypted(cipher.encrypt(tokens.accessToken()));
        connection.setRefreshTokenEncrypted(cipher.encrypt(tokens.refreshToken()));
        connection.setAccessTokenExpiresAt(tokens.expiresAt());
        connection.setConnectedAt(now);
        connection.setUpdatedAt(now);
        CalendarConnection saved = connections.save(connection);
        audit.record(userId, "CALENDAR_CONNECTED", "CALENDAR_CONNECTION", saved.getId());
        return response(provider, saved);
    }

    /** Idempotent. Revokes the grant at the provider (best effort) and forgets the tokens and the event ids. */
    public void disconnect(UUID userId, CalendarProvider provider) {
        connections.findByUserIdAndProvider(userId, provider).ifPresent(connection -> {
            if (configured(provider)) {
                String token = Optional.ofNullable(connection.getRefreshTokenEncrypted())
                        .orElse(connection.getAccessTokenEncrypted());
                try {
                    clients.get(provider).revoke(properties.of(provider), cipher.decrypt(token));
                } catch (IllegalStateException e) {
                    log.warn("Calendar {} token of {} unreadable, not revoked", provider, userId);
                }
            }
            eventLinks.deleteByUserIdAndProvider(userId, provider);
            connections.delete(connection);
            audit.record(userId, "CALENDAR_DISCONNECTED", "CALENDAR_CONNECTION", connection.getId());
        });
    }

    /** Client of the provider; package-private for {@link InterviewCalendarSync}. */
    CalendarApiClient client(CalendarProvider provider) {
        return clients.get(provider);
    }

    CalendarProperties.Provider config(CalendarProvider provider) {
        return properties.of(provider);
    }

    /**
     * A usable access token, refreshed first when it expires within {@link #EXPIRY_MARGIN}.
     *
     * @throws CalendarAccessRevokedException when the refresh is refused (the connection is then NEEDS_RECONNECT)
     * @throws CalendarProviderException      when the provider is unreachable
     */
    String accessToken(CalendarConnection connection) {
        Instant expiresAt = connection.getAccessTokenExpiresAt();
        if (expiresAt != null && expiresAt.isAfter(clock.instant().plus(EXPIRY_MARGIN))) {
            return cipher.decrypt(connection.getAccessTokenEncrypted());
        }
        return refresh(connection);
    }

    /** Refreshes now, e.g. after the API refused a token that was not expired yet. */
    String refresh(CalendarConnection connection) {
        String refreshToken = cipher.decrypt(connection.getRefreshTokenEncrypted());
        if (refreshToken == null) {
            CalendarAccessRevokedException revoked = new CalendarAccessRevokedException("aucun jeton de rafraîchissement");
            markNeedsReconnect(connection, revoked);
            throw revoked;
        }
        CalendarApiClient.Tokens tokens;
        try {
            tokens = clients.get(connection.getProvider()).refresh(properties.of(connection.getProvider()), refreshToken);
        } catch (CalendarAccessRevokedException e) {
            markNeedsReconnect(connection, e);
            throw e;
        }
        connection.setAccessTokenEncrypted(cipher.encrypt(tokens.accessToken()));
        connection.setRefreshTokenEncrypted(cipher.encrypt(tokens.refreshToken()));
        connection.setAccessTokenExpiresAt(tokens.expiresAt());
        connection.setUpdatedAt(clock.instant());
        connections.save(connection);
        return tokens.accessToken();
    }

    /** Logs, flags the connection and asks the recruiter to reconnect (one notification per transition). */
    void markNeedsReconnect(CalendarConnection connection, RuntimeException cause) {
        log.warn("Calendar {} of {} needs to be reconnected: {}", connection.getProvider(), connection.getUserId(),
                cause.getMessage());
        if (connection.getStatus() == CalendarConnectionStatus.NEEDS_RECONNECT) {
            return;
        }
        connection.setStatus(CalendarConnectionStatus.NEEDS_RECONNECT);
        connection.setUpdatedAt(clock.instant());
        connections.save(connection);
        notifications.notify(connection.getUserId(), RECONNECT_NOTIFICATION,
                "La connexion à " + connection.getProvider().label()
                        + " a expiré : reconnectez votre agenda pour y retrouver vos entretiens", SETTINGS_LINK);
    }

    private CalendarProperties.Provider requireConfigured(CalendarProvider provider) {
        CalendarProperties.Provider config = properties.of(provider);
        if (!config.configured()) {
            throw new ApiException(HttpStatus.SERVICE_UNAVAILABLE, provider.label() + " n'est pas configuré sur ce serveur");
        }
        return config;
    }

    private CalendarConnectionResponse response(CalendarProvider provider, CalendarConnection connection) {
        boolean configured = configured(provider);
        if (!configured) {
            return new CalendarConnectionResponse(provider.slug(), provider.label(), false,
                    CalendarConnectionStatus.UNAVAILABLE, null, null);
        }
        if (connection == null) {
            return new CalendarConnectionResponse(provider.slug(), provider.label(), true,
                    CalendarConnectionStatus.DISCONNECTED, null, null);
        }
        return new CalendarConnectionResponse(provider.slug(), provider.label(), true, connection.getStatus(),
                connection.getAccountEmail(), connection.getConnectedAt());
    }

    private String randomToken(int bytes) {
        byte[] raw = new byte[bytes];
        random.nextBytes(raw);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(raw);
    }

    /** PKCE S256 code challenge (RFC 7636 §4.2). */
    static String challenge(String verifier) {
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256").digest(verifier.getBytes(StandardCharsets.US_ASCII));
            return Base64.getUrlEncoder().withoutPadding().encodeToString(digest);
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }
}
