package com.smartrecruit.application.webhook;

import com.sun.net.httpserver.Headers;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.io.IOException;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.concurrent.CopyOnWriteArrayList;

import static org.assertj.core.api.Assertions.assertThat;

/** BE-API-02: what the receiver gets, against a local server that only these tests allow. */
class WebhookSenderTest {

    private record Received(String path, Headers headers, String body) {
    }

    private final Clock clock = Clock.fixed(Instant.ofEpochSecond(1_800_000_000), ZoneOffset.UTC);
    private final List<Received> received = new CopyOnWriteArrayList<>();
    private volatile int answer = 204;
    private HttpServer server;
    private String url;

    private final WebhookSender sender = new WebhookSender(new WebhookTargets() {
        @Override
        public boolean isAllowed(String target) {
            return true;
        }
    }, clock);

    @BeforeEach
    void start() throws IOException {
        server = HttpServer.create(new InetSocketAddress(InetAddress.getLoopbackAddress(), 0), 0);
        url = "http://127.0.0.1:" + server.getAddress().getPort();
        server.createContext("/", exchange -> {
            received.add(new Received(exchange.getRequestURI().getPath(), exchange.getRequestHeaders(),
                    new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8)));
            exchange.getResponseHeaders().add("Location", url + "/elsewhere");
            exchange.sendResponseHeaders(answer, -1);
            exchange.close();
        });
        server.start();
    }

    @AfterEach
    void stop() {
        server.stop(0);
    }

    @Test
    void postsTheSignedBody() {
        WebhookSender.Result result = sender.send(url + "/hook", "whsec_x", "application.received", "{\"n\":\"é\"}");

        assertThat(result).isEqualTo(new WebhookSender.Result(true, "HTTP 204"));
        assertThat(received).singleElement().satisfies(call -> {
            assertThat(call.path()).isEqualTo("/hook");
            assertThat(call.body()).isEqualTo("{\"n\":\"é\"}");
            assertThat(call.headers().getFirst("X-SmartRecruit-Event")).isEqualTo("application.received");
            assertThat(call.headers().getFirst("X-SmartRecruit-Timestamp")).isEqualTo("1800000000");
            assertThat(call.headers().getFirst("X-SmartRecruit-Signature"))
                    .isEqualTo("sha256=" + WebhookSender.sign("whsec_x", "1800000000", "{\"n\":\"é\"}"));
        });
    }

    @Test
    void doesNotFollowARedirectWhichCouldLeadToTheInternalNetwork() {
        answer = 302;

        assertThat(sender.send(url + "/hook", "s", "e", "{}")).isEqualTo(new WebhookSender.Result(false, "HTTP 302"));
        assertThat(received).extracting(Received::path).containsExactly("/hook");
    }

    @Test
    void anErrorOfTheReceiverIsAFailure() {
        answer = 500;
        assertThat(sender.send(url, "s", "e", "{}")).isEqualTo(new WebhookSender.Result(false, "HTTP 500"));
    }

    @Test
    void anUnreachableReceiverIsAFailure() {
        server.stop(0);
        assertThat(sender.send(url, "s", "e", "{}")).isEqualTo(new WebhookSender.Result(false, "Connexion impossible"));
    }

    @Test
    void anInterruptedSendingKeepsTheInterruption() {
        Thread.currentThread().interrupt();
        assertThat(sender.send(url, "s", "e", "{}").ok()).isFalse();
        assertThat(Thread.interrupted()).isTrue();
    }

    @Test
    void theAddressIsCheckedAgainBeforeSending() {
        WebhookSender strict = new WebhookSender(new WebhookTargets(), clock);

        assertThat(strict.send(url, "s", "e", "{}")).isEqualTo(new WebhookSender.Result(false, "Adresse refusée ou introuvable"));
        assertThat(received).isEmpty();
    }
}
