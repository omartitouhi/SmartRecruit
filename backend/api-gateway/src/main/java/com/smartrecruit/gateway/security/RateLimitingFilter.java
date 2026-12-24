package com.smartrecruit.gateway.security;

import io.lettuce.core.ScriptOutputType;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.time.Clock;
import java.util.ArrayDeque;
import java.util.Deque;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Brute-force / credential-stuffing protection (BE-SEC-05): at most {@code maxRequests} calls per
 * client IP and per sensitive path in a sliding window, otherwise 429 with {@code Retry-After}.
 * Runs before JWT validation so rejected calls cost nothing downstream.
 * <p>
 * Counted in Redis for all the gateways together (BE-OPS-14); without it, each gateway counts in its own memory.
 */
@Component
@Order(Ordered.HIGHEST_PRECEDENCE)
public class RateLimitingFilter extends OncePerRequestFilter {

    private static final int CLEANUP_THRESHOLD = 10_000;

    /** Same sliding window as {@link #countHere}, on the clock of Redis: 0 if allowed, otherwise the milliseconds to wait. */
    private static final String COUNT_TOGETHER = """
            local time = redis.call('TIME')
            local now = time[1] * 1000 + math.floor(time[2] / 1000)
            local window = tonumber(ARGV[1])
            redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', now - window)
            local count = redis.call('ZCARD', KEYS[1])
            if count >= tonumber(ARGV[2]) then
              return math.max(1, redis.call('ZRANGE', KEYS[1], 0, 0, 'WITHSCORES')[2] + window - now)
            end
            redis.call('ZADD', KEYS[1], now, time[1] .. '.' .. time[2] .. '.' .. count)
            redis.call('PEXPIRE', KEYS[1], window)
            return 0
            """;

    private final int maxRequests;
    private final long windowMillis;
    private final Set<String> paths;
    private final boolean trustForwardedFor;
    private final Clock clock;
    private final Redis redis;
    private final Map<String, Deque<Long>> requestLog = new ConcurrentHashMap<>();

    public RateLimitingFilter(RateLimitProperties properties, Clock clock, Redis redis) {
        this.maxRequests = properties.maxRequests();
        this.windowMillis = properties.window().toMillis();
        this.paths = Set.copyOf(properties.paths());
        this.trustForwardedFor = properties.trustForwardedFor();
        this.clock = clock;
        this.redis = redis;
    }

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        return HttpMethod.OPTIONS.matches(request.getMethod()) || !paths.contains(request.getRequestURI());
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        String key = clientIp(request) + "|" + request.getRequestURI();
        long retryAfterMillis = redis.<Long>ask(commands -> commands.eval(COUNT_TOGETHER, ScriptOutputType.INTEGER,
                        new String[]{"rate-limit:" + key}, Long.toString(windowMillis), Integer.toString(maxRequests)))
                .orElseGet(() -> countHere(key, clock.millis()));
        if (retryAfterMillis > 0) {
            response.setHeader(HttpHeaders.RETRY_AFTER, Long.toString(Math.max(1, (retryAfterMillis + 999) / 1000)));
            GatewayErrorWriter.write(response, request, HttpStatus.TOO_MANY_REQUESTS,
                    "Trop de tentatives depuis cette adresse, réessayez plus tard");
            return;
        }
        chain.doFilter(request, response);
    }

    /** @return 0 if the request is allowed, otherwise the milliseconds until a slot frees up */
    private long countHere(String key, long now) {
        if (requestLog.size() > CLEANUP_THRESHOLD) {
            requestLog.entrySet().removeIf(entry -> isExpired(entry.getValue(), now));
        }
        Deque<Long> timestamps = requestLog.computeIfAbsent(key, k -> new ArrayDeque<>());
        synchronized (timestamps) {
            while (!timestamps.isEmpty() && timestamps.peekFirst() <= now - windowMillis) {
                timestamps.pollFirst();
            }
            if (timestamps.size() >= maxRequests) {
                return timestamps.peekFirst() + windowMillis - now;
            }
            timestamps.addLast(now);
            return 0;
        }
    }

    private boolean isExpired(Deque<Long> timestamps, long now) {
        synchronized (timestamps) {
            return timestamps.isEmpty() || timestamps.peekLast() <= now - windowMillis;
        }
    }

    private String clientIp(HttpServletRequest request) {
        if (trustForwardedFor) {
            String forwarded = request.getHeader("X-Forwarded-For");
            if (forwarded != null && !forwarded.isBlank()) {
                return forwarded.split(",")[0].trim();
            }
        }
        return request.getRemoteAddr();
    }
}
