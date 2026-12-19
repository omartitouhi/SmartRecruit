package com.smartrecruit.application.calendar;

import org.springframework.core.ParameterizedTypeReference;
import org.springframework.http.HttpStatus;
import org.springframework.http.HttpStatusCode;
import org.springframework.http.MediaType;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.util.LinkedMultiValueMap;
import org.springframework.util.MultiValueMap;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;
import org.springframework.web.client.RestClientResponseException;
import org.springframework.web.util.UriComponentsBuilder;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.json.JsonMapper;

import java.net.http.HttpClient;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Base64;
import java.util.Map;

/**
 * OAuth2 authorization-code flow (with PKCE) and event calls of one calendar provider (BE-INT-04). Every URL comes
 * from {@link CalendarProperties.Provider}, so tests point them to a local stub.
 */
public abstract class CalendarApiClient {

    /** Tokens answered by the token endpoint; {@code refreshToken} may be null on a refresh (keep the old one). */
    public record Tokens(String accessToken, String refreshToken, Instant expiresAt, String accountEmail) {
    }

    /** What is written in the calendar: no personal data about the candidate (job title and a link only). */
    public record EventDetails(String title, String description, Instant start, Instant end, String location) {
    }

    private static final ParameterizedTypeReference<Map<String, Object>> JSON_OBJECT = new ParameterizedTypeReference<>() {
    };
    private static final JsonMapper JSON = JsonMapper.builder().build();

    protected final RestClient http;
    private final Clock clock;

    protected CalendarApiClient(Clock clock) {
        HttpClient httpClient = HttpClient.newBuilder().version(HttpClient.Version.HTTP_1_1)
                .connectTimeout(Duration.ofSeconds(5)).build();
        JdkClientHttpRequestFactory requestFactory = new JdkClientHttpRequestFactory(httpClient);
        requestFactory.setReadTimeout(Duration.ofSeconds(10));
        this.http = RestClient.builder().requestFactory(requestFactory).build();
        this.clock = clock;
    }

    public abstract CalendarProvider provider();

    /** Scopes requested: the account email (id_token) and read/write access to the events. */
    protected abstract String scopes();

    /** Provider-specific parameters added to the authorization URL. */
    protected abstract void customizeAuthorization(UriComponentsBuilder builder);

    public String authorizationUrl(CalendarProperties.Provider config, String redirectUri, String state, String codeChallenge) {
        UriComponentsBuilder builder = UriComponentsBuilder.fromUriString(config.authorizationUri())
                .queryParam("response_type", "code")
                .queryParam("client_id", config.clientId())
                .queryParam("redirect_uri", redirectUri)
                .queryParam("scope", scopes())
                .queryParam("state", state)
                .queryParam("code_challenge", codeChallenge)
                .queryParam("code_challenge_method", "S256");
        customizeAuthorization(builder);
        return builder.encode().build().toUriString();
    }

    /** @throws CalendarProviderException when the code is refused or the provider fails */
    public Tokens exchangeCode(CalendarProperties.Provider config, String code, String codeVerifier, String redirectUri) {
        MultiValueMap<String, String> form = new LinkedMultiValueMap<>();
        form.add("grant_type", "authorization_code");
        form.add("code", code);
        form.add("redirect_uri", redirectUri);
        form.add("code_verifier", codeVerifier);
        try {
            return tokens(postForm(config, form), null);
        } catch (RestClientException e) {
            throw new CalendarProviderException(provider().label() + " a refusé le code d'autorisation", e);
        }
    }

    /**
     * @throws CalendarAccessRevokedException when the refresh token is refused (400/401: invalid_grant, revoked)
     * @throws CalendarProviderException      on any other failure
     */
    public Tokens refresh(CalendarProperties.Provider config, String refreshToken) {
        MultiValueMap<String, String> form = new LinkedMultiValueMap<>();
        form.add("grant_type", "refresh_token");
        form.add("refresh_token", refreshToken);
        try {
            return tokens(postForm(config, form), refreshToken);
        } catch (RestClientResponseException e) {
            if (e.getStatusCode().value() == 400 || e.getStatusCode().value() == 401) {
                throw new CalendarAccessRevokedException(provider().label() + " a refusé le jeton de rafraîchissement");
            }
            throw new CalendarProviderException(provider().label() + " indisponible", e);
        } catch (RestClientException e) {
            throw new CalendarProviderException(provider().label() + " indisponible", e);
        }
    }

    /** Best effort: revokes the grant when the provider has a revocation endpoint; failures are swallowed. */
    public boolean revoke(CalendarProperties.Provider config, String token) {
        if (config.revokeUri() == null || config.revokeUri().isBlank() || token == null) {
            return false;
        }
        MultiValueMap<String, String> form = new LinkedMultiValueMap<>();
        form.add("token", token);
        try {
            http.post().uri(config.revokeUri()).contentType(MediaType.APPLICATION_FORM_URLENCODED).body(form)
                    .retrieve().toBodilessEntity();
            return true;
        } catch (RestClientException e) {
            return false;
        }
    }

    /** @return the id of the created event */
    public String createEvent(CalendarProperties.Provider config, String accessToken, EventDetails event) {
        Map<String, Object> created = call(() -> http.post().uri(eventsUri(config))
                .headers(headers -> headers.setBearerAuth(accessToken))
                .contentType(MediaType.APPLICATION_JSON).body(eventBody(event))
                .retrieve().body(JSON_OBJECT));
        Object id = created == null ? null : created.get("id");
        if (id == null) {
            throw new CalendarProviderException(provider().label() + " n'a pas renvoyé d'identifiant d'événement", null);
        }
        return id.toString();
    }

    /** @return false when the event no longer exists (deleted by the recruiter): create a new one */
    public boolean updateEvent(CalendarProperties.Provider config, String accessToken, String eventId, EventDetails event) {
        try {
            call(() -> updateRequest(config, eventId).headers(headers -> headers.setBearerAuth(accessToken))
                    .contentType(MediaType.APPLICATION_JSON).body(eventBody(event))
                    .retrieve().toBodilessEntity());
            return true;
        } catch (CalendarProviderException e) {
            if (gone(e)) {
                return false;
            }
            throw e;
        }
    }

    /** An event already gone (404/410) counts as deleted. */
    public void deleteEvent(CalendarProperties.Provider config, String accessToken, String eventId) {
        try {
            call(() -> http.delete().uri(eventsUri(config) + "/{id}", eventId)
                    .headers(headers -> headers.setBearerAuth(accessToken))
                    .retrieve().toBodilessEntity());
        } catch (CalendarProviderException e) {
            if (!gone(e)) {
                throw e;
            }
        }
    }

    /** Collection of the events of the account's main calendar. */
    protected abstract String eventsUri(CalendarProperties.Provider config);

    /** PUT (Google, full replace) or PATCH (Microsoft Graph) of one event. */
    protected abstract RestClient.RequestBodySpec updateRequest(CalendarProperties.Provider config, String eventId);

    protected abstract Map<String, Object> eventBody(EventDetails event);

    private Map<String, Object> postForm(CalendarProperties.Provider config, MultiValueMap<String, String> form) {
        form.add("client_id", config.clientId());
        form.add("client_secret", config.clientSecret());
        return http.post().uri(config.tokenUri()).contentType(MediaType.APPLICATION_FORM_URLENCODED)
                .accept(MediaType.APPLICATION_JSON).body(form).retrieve().body(JSON_OBJECT);
    }

    private Tokens tokens(Map<String, Object> body, String previousRefreshToken) {
        if (body == null || body.get("access_token") == null) {
            throw new CalendarProviderException(provider().label() + " n'a pas renvoyé de jeton d'accès", null);
        }
        Object refresh = body.get("refresh_token");
        long expiresIn = body.get("expires_in") instanceof Number number ? number.longValue() : 3600;
        return new Tokens(body.get("access_token").toString(), refresh == null ? previousRefreshToken : refresh.toString(),
                clock.instant().plusSeconds(expiresIn), emailFrom(body.get("id_token")));
    }

    /**
     * Email claim of the id_token. The token comes straight from the provider's token endpoint over TLS, so its
     * signature need not be checked (OpenID Connect Core §3.1.3.7); it is only used as a display label.
     */
    static String emailFrom(Object idToken) {
        if (!(idToken instanceof String jwt)) {
            return null;
        }
        String[] parts = jwt.split("\\.");
        if (parts.length < 2) {
            return null;
        }
        try {
            Map<?, ?> claims = JSON.readValue(new String(Base64.getUrlDecoder().decode(parts[1]), StandardCharsets.UTF_8), Map.class);
            Object email = claims.get("email") != null ? claims.get("email") : claims.get("preferred_username");
            return email == null ? null : email.toString();
        } catch (IllegalArgumentException | JacksonException e) {
            return null;
        }
    }

    /** Runs an event call: 401/403 mean the access token is no longer accepted, anything else is a provider error. */
    private <T> T call(java.util.function.Supplier<T> request) {
        try {
            return request.get();
        } catch (RestClientResponseException e) {
            HttpStatusCode status = e.getStatusCode();
            if (status.value() == HttpStatus.UNAUTHORIZED.value() || status.value() == HttpStatus.FORBIDDEN.value()) {
                throw new CalendarAccessRevokedException(provider().label() + " a refusé le jeton d'accès");
            }
            throw new CalendarProviderException(provider().label() + " a répondu " + status.value(), e);
        } catch (RestClientException e) {
            throw new CalendarProviderException(provider().label() + " indisponible", e);
        }
    }

    private static boolean gone(CalendarProviderException e) {
        return e.getCause() instanceof RestClientResponseException response
                && (response.getStatusCode().value() == 404 || response.getStatusCode().value() == 410);
    }
}
