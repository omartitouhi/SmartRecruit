package com.smartrecruit.gateway.security;

import io.lettuce.core.ClientOptions;
import io.lettuce.core.RedisClient;
import io.lettuce.core.RedisException;
import io.lettuce.core.RedisURI;
import io.lettuce.core.SocketOptions;
import io.lettuce.core.api.StatefulRedisConnection;
import io.lettuce.core.api.sync.RedisCommands;
import jakarta.annotation.PreDestroy;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Optional;
import java.util.function.Function;

/**
 * BE-OPS-14: what the replicas of a service share. Never required: the caller has its own answer for an empty result. After a
 * failure Redis is left alone for 10 s, so that an outage does not slow the requests down.
 */
@Component
public class Redis {

    private static final Logger log = LoggerFactory.getLogger(Redis.class);
    private static final Duration PAUSE = Duration.ofSeconds(10);

    private final RedisClient client;
    private final Clock clock;
    private volatile Instant pausedUntil = Instant.MIN;
    private StatefulRedisConnection<String, String> connection;

    @Autowired
    public Redis(@Value("${shared-store.host:}") String host, @Value("${shared-store.port:6379}") int port,
                 @Value("${shared-store.password:}") String password, Clock clock) {
        this(host.isBlank() ? null : client(host, port, password), clock);
    }

    Redis(RedisClient client, Clock clock) {
        this.client = client;
        this.clock = clock;
    }

    private static RedisClient client(String host, int port, String password) {
        RedisURI.Builder uri = RedisURI.builder().withHost(host).withPort(port).withTimeout(Duration.ofMillis(500));
        if (!password.isBlank()) {
            uri.withPassword(password.toCharArray());
        }
        RedisClient client = RedisClient.create(uri.build());
        client.setOptions(ClientOptions.builder()
                .disconnectedBehavior(ClientOptions.DisconnectedBehavior.REJECT_COMMANDS)
                .socketOptions(SocketOptions.builder().connectTimeout(Duration.ofSeconds(1)).build()).build());
        return client;
    }

    /** Empty when Redis is not configured or does not answer. */
    public <T> Optional<T> ask(Function<RedisCommands<String, String>, T> command) {
        if (client == null || clock.instant().isBefore(pausedUntil)) {
            return Optional.empty();
        }
        try {
            return Optional.of(command.apply(commands()));
        } catch (RedisException e) {
            pausedUntil = clock.instant().plus(PAUSE);
            log.warn("Redis indisponible, chaque exemplaire travaille seul : {}", e.getMessage());
            return Optional.empty();
        }
    }

    /** Opened at the first use, then reopened by the client itself. */
    private synchronized RedisCommands<String, String> commands() {
        if (connection == null) {
            if (clock.instant().isBefore(pausedUntil)) {
                throw new RedisException("connexion refusée à l'instant");
            }
            connection = client.connect();
        }
        return connection.sync();
    }

    @PreDestroy
    void close() {
        if (client != null) {
            client.shutdown();
        }
    }
}
