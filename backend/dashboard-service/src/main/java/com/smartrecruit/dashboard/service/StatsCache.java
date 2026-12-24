package com.smartrecruit.dashboard.service;

import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.ObjectMapper;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.Predicate;
import java.util.function.Supplier;

/** BE-OPS-14: figures kept for a while in Redis, for every replica; while Redis is down, each replica keeps its own. */
@Component
@RequiredArgsConstructor
public class StatsCache {

    private static final int MAX_LOCAL_ENTRIES = 500;

    private final Redis redis;
    private final ObjectMapper json;
    private final Clock clock;
    private final Map<String, Entry> local = new ConcurrentHashMap<>();

    /** @param complete tells whether a value may be kept, for the figures that miss a source */
    public <T> T get(String key, Class<T> type, Duration ttl, Supplier<T> source, Predicate<T> complete) {
        if (ttl.isZero()) {
            return source.get();
        }
        String name = "stats:" + key;
        T kept = read(name, type);
        if (kept != null) {
            return kept;
        }
        T value = source.get();
        if (complete.test(value)) {
            write(name, json.writeValueAsString(value), ttl);
        }
        return value;
    }

    private <T> T read(String name, Class<T> type) {
        Optional<Optional<String>> shared = redis.ask(commands -> Optional.ofNullable(commands.get(name)));
        // Redis answering "nothing" is an answer: the local entry may be older.
        String text = shared.isPresent() ? shared.get().orElse(null) : local(name);
        try {
            return text == null ? null : json.readValue(text, type);
        } catch (JacksonException e) {
            return null; // written by another version of the service
        }
    }

    private String local(String name) {
        Entry entry = local.get(name);
        return entry != null && clock.instant().isBefore(entry.expiresAt()) ? entry.text() : null;
    }

    private void write(String name, String text, Duration ttl) {
        if (redis.ask(commands -> commands.psetex(name, ttl.toMillis(), text)).isEmpty()) {
            if (local.size() >= MAX_LOCAL_ENTRIES) {
                local.clear();
            }
            local.put(name, new Entry(text, clock.instant().plus(ttl)));
        }
    }

    private record Entry(String text, Instant expiresAt) {
    }
}
