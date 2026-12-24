package com.smartrecruit.gateway.security;

import io.lettuce.core.RedisClient;
import io.lettuce.core.RedisException;
import io.lettuce.core.ScriptOutputType;
import io.lettuce.core.api.StatefulRedisConnection;
import io.lettuce.core.api.sync.RedisCommands;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockFilterChain;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class RateLimitingFilterTest {

    private static final String LOGIN = "/api/v1/auth/login";

    private final MovableClock clock = new MovableClock();
    private RateLimitingFilter filter;

    @BeforeEach
    void setUp() {
        filter = filter(false);
    }

    private RateLimitingFilter filter(boolean trustForwardedFor) {
        return new RateLimitingFilter(new RateLimitProperties(3, Duration.ofMinutes(5),
                List.of(LOGIN, "/api/v1/auth/register"), trustForwardedFor), clock, new Redis("", 0, "", clock));
    }

    private MockHttpServletResponse call(RateLimitingFilter target, String path, String ip, String forwardedFor)
            throws Exception {
        MockHttpServletRequest request = new MockHttpServletRequest("POST", path);
        request.setRequestURI(path);
        request.setRemoteAddr(ip);
        if (forwardedFor != null) {
            request.addHeader("X-Forwarded-For", forwardedFor);
        }
        MockHttpServletResponse response = new MockHttpServletResponse();
        target.doFilter(request, response, new MockFilterChain());
        return response;
    }

    private MockHttpServletResponse call(String path, String ip) throws Exception {
        return call(filter, path, ip, null);
    }

    @Test
    void requestsAboveTheLimitGet429WithRetryAfter() throws Exception {
        for (int i = 0; i < 3; i++) {
            assertThat(call(LOGIN, "10.0.0.1").getStatus()).isEqualTo(200);
            clock.advance(Duration.ofSeconds(30));
        }

        MockHttpServletResponse blocked = call(LOGIN, "10.0.0.1");

        assertThat(blocked.getStatus()).isEqualTo(429);
        assertThat(blocked.getContentAsString()).contains("\"status\":429");
        // the first request was 90 s ago: a slot frees up in 5 min - 90 s
        assertThat(blocked.getHeader("Retry-After")).isEqualTo("210");
    }

    @Test
    void slotsAreFreedOnceTheWindowSlides() throws Exception {
        for (int i = 0; i < 3; i++) {
            call(LOGIN, "10.0.0.1");
        }
        assertThat(call(LOGIN, "10.0.0.1").getStatus()).isEqualTo(429);

        clock.advance(Duration.ofMinutes(5));

        assertThat(call(LOGIN, "10.0.0.1").getStatus()).isEqualTo(200);
    }

    @Test
    void rejectedRequestsAreNotCounted() throws Exception {
        for (int i = 0; i < 10; i++) {
            call(LOGIN, "10.0.0.1");
        }
        clock.advance(Duration.ofMinutes(5).plusSeconds(1));

        for (int i = 0; i < 3; i++) {
            assertThat(call(LOGIN, "10.0.0.1").getStatus()).isEqualTo(200);
        }
    }

    @Test
    void limitIsPerIpAndPerPath() throws Exception {
        for (int i = 0; i < 3; i++) {
            call(LOGIN, "10.0.0.1");
        }

        assertThat(call(LOGIN, "10.0.0.1").getStatus()).isEqualTo(429);
        assertThat(call(LOGIN, "10.0.0.2").getStatus()).isEqualTo(200);
        assertThat(call("/api/v1/auth/register", "10.0.0.1").getStatus()).isEqualTo(200);
    }

    /** BE-OPS-14; the script itself is checked on a real Redis by backend/e2e/e2e_redis.py. */
    @Test
    @SuppressWarnings("unchecked")
    void redisDecidesForAllTheGatewaysAndEachCountsAloneWithoutIt() throws Exception {
        RedisCommands<String, String> commands = mock(RedisCommands.class);
        StatefulRedisConnection<String, String> connection = mock(StatefulRedisConnection.class);
        RedisClient client = mock(RedisClient.class);
        when(client.connect()).thenReturn(connection);
        when(connection.sync()).thenReturn(commands);
        when(commands.eval(anyString(), eq(ScriptOutputType.INTEGER), eq(new String[]{"rate-limit:10.0.0.1|" + LOGIN}), eq("300000"), eq("3")))
                .thenReturn(0L, 1500L).thenThrow(new RedisException("arrêté"));
        RateLimitingFilter shared = new RateLimitingFilter(new RateLimitProperties(3, Duration.ofMinutes(5), List.of(LOGIN), false),
                clock, new Redis(client, clock));

        assertThat(call(shared, LOGIN, "10.0.0.1", null).getStatus()).isEqualTo(200);
        MockHttpServletResponse blocked = call(shared, LOGIN, "10.0.0.1", null);
        assertThat(blocked.getStatus()).isEqualTo(429);
        assertThat(blocked.getHeader("Retry-After")).isEqualTo("2");

        for (int i = 0; i < 3; i++) {
            assertThat(call(shared, LOGIN, "10.0.0.1", null).getStatus()).isEqualTo(200);
        }
        assertThat(call(shared, LOGIN, "10.0.0.1", null).getStatus()).isEqualTo(429);
        verify(commands, times(3)).eval(anyString(), eq(ScriptOutputType.INTEGER), any(String[].class), anyString(), anyString());
    }

    @Test
    void otherPathsAreNeverLimited() throws Exception {
        for (int i = 0; i < 20; i++) {
            assertThat(call("/api/v1/jobs", "10.0.0.1").getStatus()).isEqualTo(200);
        }
    }

    @Test
    void forwardedForIsIgnoredUnlessTrusted() throws Exception {
        for (int i = 0; i < 3; i++) {
            call(filter, LOGIN, "10.0.0.1", "203.0.113." + i);
        }
        assertThat(call(filter, LOGIN, "10.0.0.1", "203.0.113.99").getStatus()).isEqualTo(429);

        RateLimitingFilter behindProxy = filter(true);
        for (int i = 0; i < 3; i++) {
            call(behindProxy, LOGIN, "10.0.0.1", "203.0.113.7, 10.0.0.1");
        }
        assertThat(call(behindProxy, LOGIN, "10.0.0.1", "203.0.113.7").getStatus()).isEqualTo(429);
        assertThat(call(behindProxy, LOGIN, "10.0.0.1", "203.0.113.8").getStatus()).isEqualTo(200);
    }

    @Test
    void withoutAForwardedAddressTheConnectionAddressCounts() throws Exception {
        RateLimitingFilter behindProxy = filter(true);
        for (int i = 0; i < 3; i++) {
            call(behindProxy, LOGIN, "10.0.0.1", i == 0 ? " " : null);
        }
        assertThat(call(behindProxy, LOGIN, "10.0.0.1", null).getStatus()).isEqualTo(429);
        assertThat(call(behindProxy, LOGIN, "10.0.0.2", null).getStatus()).isEqualTo(200);
    }

    @Test
    void preflightRequestsAreNotCounted() throws Exception {
        for (int i = 0; i < 5; i++) {
            MockHttpServletRequest preflight = new MockHttpServletRequest("OPTIONS", LOGIN);
            preflight.setRemoteAddr("10.0.0.1");
            filter.doFilter(preflight, new MockHttpServletResponse(), new MockFilterChain());
        }
        assertThat(call(LOGIN, "10.0.0.1").getStatus()).isEqualTo(200);
    }

    /** The cleanup of a crowded log drops the expired addresses, never one that is still blocked. */
    @Test
    void cleanupUnderLoadKeepsBlockedAddressesBlocked() throws Exception {
        for (int i = 0; i <= 10_000; i++) {
            call(LOGIN, "old-" + i);
        }
        clock.advance(Duration.ofMinutes(4));
        for (int i = 0; i < 3; i++) {
            call(LOGIN, "10.0.0.1");
        }
        clock.advance(Duration.ofMinutes(2));

        assertThat(call(LOGIN, "10.0.0.1").getStatus()).isEqualTo(429);
        assertThat(call(LOGIN, "old-1").getStatus()).isEqualTo(200);
    }

    private static final class MovableClock extends Clock {
        private Instant now = Instant.parse("2026-10-17T10:00:00Z");

        void advance(Duration duration) {
            now = now.plus(duration);
        }

        @Override
        public ZoneId getZone() {
            return ZoneOffset.UTC;
        }

        @Override
        public Clock withZone(ZoneId zone) {
            return this;
        }

        @Override
        public Instant instant() {
            return now;
        }
    }
}
