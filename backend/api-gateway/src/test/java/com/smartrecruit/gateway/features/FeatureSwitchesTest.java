package com.smartrecruit.gateway.features;

import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.io.IOException;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CopyOnWriteArrayList;

import static org.assertj.core.api.Assertions.assertThat;

/** BE-CTRL-01: what an admin switches on screen wins over the configuration, and survives an outage of dashboard-service. */
class FeatureSwitchesTest {

    private HttpServer dashboard;
    private volatile int status = 200;
    private volatile String body = "{\"mentoring\":false}";
    private final List<String> roles = new CopyOnWriteArrayList<>();
    private FeatureSwitches switches;

    @BeforeEach
    void start() throws IOException {
        dashboard = HttpServer.create(new InetSocketAddress("localhost", 0), 0);
        dashboard.createContext("/internal/v1/features", exchange -> {
            roles.add(exchange.getRequestHeaders().getFirst("X-Auth-User-Role"));
            byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
            exchange.sendResponseHeaders(status, bytes.length);
            exchange.getResponseBody().write(bytes);
            exchange.close();
        });
        dashboard.start();
        switches = new FeatureSwitches("http://localhost:" + dashboard.getAddress().getPort() + "/internal/v1/features",
                Duration.ofMillis(20), "secret", Clock.systemUTC());
    }

    @AfterEach
    void stop() {
        switches.stop();
        dashboard.stop(0);
    }

    @Test
    void theChoiceOfAnAdminWinsOverTheConfiguration() {
        FeatureFlags flags = new FeatureFlags(new FeatureFlagProperties(null, Map.of("mentoring", true, "events", false), null), switches);
        assertThat(flags.enabled("mentoring")).isTrue();

        switches.read();

        assertThat(roles).containsExactly("SERVICE");
        assertThat(flags.enabled("mentoring")).isFalse();
        assertThat(flags.enabled("events")).isFalse();
    }

    @Test
    void theLastKnownValuesStayWhileDashboardServiceIsDown() {
        switches.read();
        status = 503;
        switches.read();
        status = 200;
        body = "not json";
        switches.read();
        dashboard.stop(0);
        switches.read();
        assertThat(switches.current()).isEqualTo(Map.of("mentoring", false));
    }

    @Test
    void theyAreReadAgainInTheBackground() throws Exception {
        switches.start();
        waitFor(Map.of("mentoring", false));
        body = "{}";
        waitFor(Map.of());
    }

    private void waitFor(Map<String, Boolean> expected) throws InterruptedException {
        for (int i = 0; i < 250 && !switches.current().equals(expected); i++) {
            Thread.sleep(20);
        }
        assertThat(switches.current()).isEqualTo(expected);
    }
}
