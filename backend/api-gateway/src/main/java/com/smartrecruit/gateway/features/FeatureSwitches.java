package com.smartrecruit.gateway.features;

import com.smartrecruit.gateway.security.InternalIdentityHeaders;
import jakarta.annotation.PostConstruct;
import jakarta.annotation.PreDestroy;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.ObjectMapper;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Clock;
import java.time.Duration;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;

/**
 * BE-CTRL-01: features an admin switched on screen, read from dashboard-service every few seconds in the background, so that
 * no request waits for them. While dashboard-service does not answer, the last known values stay.
 */
@Component
public class FeatureSwitches {

    private static final Logger log = LoggerFactory.getLogger(FeatureSwitches.class);
    private static final String SERVICE_ID = new UUID(0, 0).toString();
    private static final String SERVICE_ROLE = "SERVICE";

    private final String source;
    private final Duration refresh;
    private final String secret;
    private final Clock clock;
    private final ObjectMapper mapper = new ObjectMapper();
    private final HttpClient client = HttpClient.newBuilder().version(HttpClient.Version.HTTP_1_1).connectTimeout(Duration.ofSeconds(3)).build();
    private final ScheduledExecutorService timer = Executors.newSingleThreadScheduledExecutor(
            Thread.ofPlatform().daemon().name("feature-switches").factory());
    private volatile Map<String, Boolean> current = Map.of();
    private boolean reachable = true;

    public FeatureSwitches(@Value("${features.source:}") String source, @Value("${features.refresh:10s}") Duration refresh,
                           @Value("${security.internal-auth.secret}") String secret, Clock clock) {
        this.source = source;
        this.refresh = refresh;
        this.secret = secret;
        this.clock = clock;
    }

    @PostConstruct
    void start() {
        if (!source.isBlank()) {
            timer.scheduleWithFixedDelay(this::read, 0, refresh.toMillis(), TimeUnit.MILLISECONDS);
        }
    }

    @PreDestroy
    void stop() {
        timer.shutdownNow();
    }

    public Map<String, Boolean> current() {
        return current;
    }

    /** Never throws: an exception would stop the timer. */
    void read() {
        long now = clock.instant().getEpochSecond();
        HttpRequest request = HttpRequest.newBuilder(URI.create(source)).timeout(Duration.ofSeconds(5))
                .header(InternalIdentityHeaders.USER_ID, SERVICE_ID)
                .header(InternalIdentityHeaders.USER_ROLE, SERVICE_ROLE)
                .header(InternalIdentityHeaders.TIMESTAMP, Long.toString(now))
                .header(InternalIdentityHeaders.SIGNATURE, InternalIdentityHeaders.sign(secret, SERVICE_ID, SERVICE_ROLE, now))
                .build();
        try {
            HttpResponse<String> response = client.send(request, HttpResponse.BodyHandlers.ofString());
            if (response.statusCode() != 200) {
                lost("réponse " + response.statusCode());
                return;
            }
            current = mapper.readValue(response.body(), new TypeReference<Map<String, Boolean>>() {
            });
            reachable = true;
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        } catch (Exception e) {
            lost(e.getClass().getSimpleName());
        }
    }

    /** One line per outage. */
    private void lost(String reason) {
        if (reachable) {
            log.warn("Réglages des fonctionnalités illisibles ({}), les derniers connus restent", reason);
        }
        reachable = false;
    }
}
