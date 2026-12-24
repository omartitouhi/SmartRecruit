package com.smartrecruit.gateway.security;

import com.smartrecruit.gateway.tracing.TraceFilter;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.client.HttpClientErrorException;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.net.http.HttpClient;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Clock;
import java.time.Duration;
import java.util.HexFormat;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Public API (BE-API-01): {@code X-Api-Key} instead of a JWT. user-service tells the company of the key, which is
 * forwarded as a signed {@code PARTNER} identity; 401 for an unknown or revoked key, 429 above
 * {@value #MAX_PER_MINUTE} calls a minute for a company, all its keys together. Only GET on the exact {@link #PATHS}.
 */
@Component
@Order(Ordered.HIGHEST_PRECEDENCE + 5)
public class ApiKeyFilter extends OncePerRequestFilter {

    public static final Set<String> PATHS = Set.of("/api/public/v1/jobs", "/api/public/v1/applications");

    static final int MAX_PER_MINUTE = 100;
    private static final String HEADER = "X-Api-Key";
    private static final String SERVICE_ID = new UUID(0, 0).toString();

    private record KeyOwner(UUID companyId) {
    }

    private record Window(long minute, int calls) {
    }

    private final RestClient userService;
    private final String internalSecret;
    private final Clock clock;
    private final Redis redis;
    /** Used while Redis is not there to count for all the gateways (BE-OPS-14). */
    private final Map<UUID, Window> windows = new ConcurrentHashMap<>();

    public ApiKeyFilter(@Value("${services.user-service.uri}") String userServiceUri, GatewaySecurityProperties properties, Clock clock, Redis redis) {
        JdkClientHttpRequestFactory factory = new JdkClientHttpRequestFactory(HttpClient.newBuilder()
                .version(HttpClient.Version.HTTP_1_1).connectTimeout(Duration.ofSeconds(3)).build());
        factory.setReadTimeout(Duration.ofSeconds(5));
        this.userService = RestClient.builder().baseUrl(userServiceUri).requestFactory(factory).build();
        this.internalSecret = properties.internalAuth().secret();
        this.clock = clock;
        this.redis = redis;
    }

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        return !PATHS.contains(request.getRequestURI());
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        if (!HttpMethod.GET.matches(request.getMethod())) {
            GatewayErrorWriter.write(response, request, HttpStatus.METHOD_NOT_ALLOWED, "Lecture seule : utilisez GET");
            return;
        }
        String key = request.getHeader(HEADER);
        UUID companyId;
        try {
            companyId = key == null || key.isBlank() ? null : ownerOf(key.strip(), request.getHeader(TraceFilter.HEADER));
        } catch (RestClientException e) {
            GatewayErrorWriter.write(response, request, HttpStatus.SERVICE_UNAVAILABLE, "Service momentanément indisponible");
            return;
        }
        if (companyId == null) {
            GatewayErrorWriter.write(response, request, HttpStatus.UNAUTHORIZED, "Clé d'API absente, inconnue ou révoquée (en-tête X-Api-Key)");
            return;
        }
        long now = clock.instant().getEpochSecond();
        if (callsThisMinute(companyId, now / 60) > MAX_PER_MINUTE) {
            response.setHeader(HttpHeaders.RETRY_AFTER, Long.toString(60 - now % 60));
            GatewayErrorWriter.write(response, request, HttpStatus.TOO_MANY_REQUESTS, "Plus de " + MAX_PER_MINUTE + " requêtes par minute");
            return;
        }
        chain.doFilter(new IdentityRequestWrapper(request, identity(companyId.toString(), "PARTNER", now)), response);
    }

    private long callsThisMinute(UUID companyId, long minute) {
        return redis.ask(commands -> {
            String key = "api-calls:" + companyId + ":" + minute;
            long calls = commands.incr(key);
            commands.expire(key, 120);
            return calls;
        }).orElseGet(() -> (long) windows.merge(companyId, new Window(minute, 1),
                (old, first) -> old.minute() == first.minute() ? new Window(old.minute(), old.calls() + 1) : first).calls());
    }

    private UUID ownerOf(String key, String traceparent) {
        try {
            KeyOwner owner = userService.get().uri("/internal/v1/api-keys/{hash}", sha256(key))
                    .headers(headers -> identity(SERVICE_ID, "SERVICE", clock.instant().getEpochSecond()).forEach(headers::set))
                    .header(TraceFilter.HEADER, traceparent)
                    .retrieve().body(KeyOwner.class);
            return owner == null ? null : owner.companyId();
        } catch (HttpClientErrorException.NotFound e) {
            return null;
        }
    }

    private Map<String, String> identity(String id, String role, long timestamp) {
        return Map.of(InternalIdentityHeaders.USER_ID, id, InternalIdentityHeaders.USER_ROLE, role,
                InternalIdentityHeaders.TIMESTAMP, Long.toString(timestamp),
                InternalIdentityHeaders.SIGNATURE, InternalIdentityHeaders.sign(internalSecret, id, role, timestamp));
    }

    /** Same hash as {@code InvitationTokens.hash} in user-service. */
    private static String sha256(String value) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("SHA-256 indisponible", e);
        }
    }
}
