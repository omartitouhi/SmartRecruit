package com.smartrecruit.dashboard.service;

import io.lettuce.core.RedisClient;
import io.lettuce.core.RedisConnectionException;
import io.lettuce.core.api.StatefulRedisConnection;
import io.lettuce.core.api.sync.RedisCommands;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.ObjectMapper;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.atomic.AtomicInteger;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/** BE-OPS-14 with a scripted Redis; backend/e2e/e2e_redis.py uses a real one. */
@SuppressWarnings("unchecked")
class StatsCacheTest {

    private record Figures(Integer count) {
    }

    private static final Duration TTL = Duration.ofMinutes(1);

    private final Map<String, String> stored = new HashMap<>();
    private final RedisClient client = mock(RedisClient.class);
    private final RedisCommands<String, String> commands = mock(RedisCommands.class);
    private final Clock clock = mock(Clock.class);
    private final AtomicInteger reads = new AtomicInteger();
    private Instant now = Instant.parse("2026-12-24T10:00:00Z");

    @BeforeEach
    void setUp() {
        StatefulRedisConnection<String, String> connection = mock(StatefulRedisConnection.class);
        when(client.connect()).thenReturn(connection);
        when(connection.sync()).thenReturn(commands);
        when(commands.get(anyString())).thenAnswer(call -> stored.get(call.<String>getArgument(0)));
        when(commands.psetex(anyString(), anyLong(), anyString())).thenAnswer(call -> {
            stored.put(call.getArgument(0), call.getArgument(2));
            return "OK";
        });
        when(clock.instant()).thenAnswer(call -> now);
    }

    private StatsCache replica() {
        return new StatsCache(new Redis(client, clock), new ObjectMapper(), clock);
    }

    private int count(StatsCache cache) {
        return cache.get("global", Figures.class, TTL, () -> new Figures(reads.incrementAndGet()), figures -> true).count();
    }

    @Test
    void theReplicasShareTheFigures() {
        assertThat(count(replica())).isEqualTo(1);
        assertThat(count(replica())).isEqualTo(1);
        verify(commands).psetex("stats:global", 60_000, "{\"count\":1}");
    }

    @Test
    void figuresMissingASourceAreNotKept() {
        replica().get("partial", Figures.class, TTL, () -> new Figures(null), figures -> figures.count() != null);
        assertThat(stored).isEmpty();
    }

    @Test
    void aValueOfAnotherVersionIsReadAgain() {
        stored.put("stats:global", "[]");
        assertThat(count(replica())).isEqualTo(1);
    }

    @Test
    void withoutRedisEachReplicaKeepsItsOwnAndRedisIsLeftAloneForAWhile() {
        when(client.connect()).thenThrow(new RedisConnectionException("arrêté"));
        StatsCache first = replica();
        assertThat(count(first)).isEqualTo(1);
        assertThat(count(first)).isEqualTo(1);
        verify(client, times(1)).connect();
        assertThat(count(replica())).isEqualTo(2);

        now = now.plus(TTL);
        assertThat(count(first)).isEqualTo(3);
        verify(client, times(3)).connect();
    }

    @Test
    void onceRedisIsBackTheEntriesOfTheOutageAreForgotten() {
        when(commands.get(anyString())).thenThrow(new RedisConnectionException("arrêté")).thenAnswer(call -> stored.get(call.<String>getArgument(0)));
        StatsCache cache = replica();
        assertThat(count(cache)).isEqualTo(1);
        now = now.plusSeconds(11); // the outage entry is still valid, but Redis answers again
        assertThat(count(cache)).isEqualTo(2);
        assertThat(stored).containsEntry("stats:global", "{\"count\":2}");
    }

    @Test
    void theClientClosesWithTheService() {
        new Redis(client, clock).close();
        verify(client).shutdown();
        new Redis("", 6379, "", clock).close();
        new Redis("localhost", 1, "secret", clock).close();
    }
}
