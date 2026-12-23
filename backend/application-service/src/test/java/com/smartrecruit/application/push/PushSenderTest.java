package com.smartrecruit.application.push;

import com.smartrecruit.application.webhook.WebhookTargets;
import com.sun.net.httpserver.Headers;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.io.IOException;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.security.KeyPair;
import java.security.Signature;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** BE-NOTIF-03: what the push service receives, against a local server that only these tests allow. */
class PushSenderTest {

    // Example of RFC 8291, appendix A.
    private static final String SENDER_PRIVATE = "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw";
    private static final String SENDER_PUBLIC = "BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8";
    private static final String BROWSER_PUBLIC = "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4";
    private static final String AUTH = "BTBZMqHH6r4Tts7J_aSIgg";
    private static final String SALT = "DGv6ra1nlYgDCS1FRnbzlw";

    private final Clock clock = Clock.fixed(Instant.ofEpochSecond(1_800_000_000), ZoneOffset.UTC);
    private final WebhookTargets anywhere = new WebhookTargets() {
        @Override
        public boolean isAllowed(String target) {
            return true;
        }
    };
    private final PushSender sender = sender(SENDER_PUBLIC, SENDER_PRIVATE);
    private HttpServer server;
    private volatile int answer = 201;
    private volatile Headers headers;
    private volatile byte[] body;
    private PushSubscription browser;

    private PushSender sender(String publicKey, String privateKey) {
        return new PushSender(new PushProperties(publicKey, privateKey, "mailto:contact@smartrecruit.test"), anywhere, clock);
    }

    @BeforeEach
    void start() throws IOException {
        server = HttpServer.create(new InetSocketAddress(InetAddress.getLoopbackAddress(), 0), 0);
        server.createContext("/", exchange -> {
            headers = exchange.getRequestHeaders();
            body = exchange.getRequestBody().readAllBytes();
            exchange.sendResponseHeaders(answer, -1);
            exchange.close();
        });
        server.start();
        browser = new PushSubscription("http://127.0.0.1:" + server.getAddress().getPort() + "/push/1", UUID.randomUUID(),
                BROWSER_PUBLIC, AUTH, clock.instant());
    }

    @AfterEach
    void stop() {
        server.stop(0);
    }

    @Test
    void encryptsAsInTheExampleOfTheStandard() throws Exception {
        KeyPair keys = new KeyPair(WebPushCrypto.publicKey(WebPushCrypto.decode(SENDER_PUBLIC)),
                WebPushCrypto.privateKey(WebPushCrypto.decode(SENDER_PRIVATE)));

        byte[] encrypted = WebPushCrypto.encrypt("When I grow up, I want to be a watermelon".getBytes(StandardCharsets.UTF_8),
                WebPushCrypto.decode(BROWSER_PUBLIC), WebPushCrypto.decode(AUTH), keys, WebPushCrypto.decode(SALT));

        assertThat(WebPushCrypto.encode(encrypted)).isEqualTo("DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27ml"
                + "mlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN");
    }

    @Test
    void signsTheRequestForThePushService() throws Exception {
        assertThat(sender.send(browser, "{}")).isTrue();

        assertThat(headers.getFirst("Content-Encoding")).isEqualTo("aes128gcm");
        assertThat(headers.getFirst("TTL")).isEqualTo("86400");
        assertThat(body).hasSize(16 + 4 + 1 + 65 + 2 + 1 + 16);
        String authorization = headers.getFirst("Authorization");
        assertThat(authorization).startsWith("vapid t=").endsWith(", k=" + SENDER_PUBLIC);
        String[] token = authorization.substring("vapid t=".length(), authorization.indexOf(',')).split("\\.");
        assertThat(new String(WebPushCrypto.decode(token[1]), StandardCharsets.UTF_8)).isEqualTo(
                "{\"aud\":\"http://127.0.0.1:%d\",\"exp\":%d,\"sub\":\"mailto:contact@smartrecruit.test\"}"
                        .formatted(server.getAddress().getPort(), 1_800_000_000 + 12 * 3600));
        Signature check = Signature.getInstance("SHA256withECDSAinP1363Format");
        check.initVerify(WebPushCrypto.publicKey(WebPushCrypto.decode(SENDER_PUBLIC)));
        check.update((token[0] + "." + token[1]).getBytes(StandardCharsets.US_ASCII));
        assertThat(check.verify(WebPushCrypto.decode(token[2]))).isTrue();
    }

    @Test
    void onlyAGoneSubscriptionIsToBeDeleted() {
        for (int gone : new int[]{404, 410}) {
            answer = gone;
            assertThat(sender.send(browser, "{}")).isFalse();
        }
        answer = 503;
        assertThat(sender.send(browser, "{}")).isTrue();
        server.stop(0);
        assertThat(sender.send(browser, "{}")).isTrue();
    }

    @Test
    void aRefusedAddressIsNotCalled() {
        PushSender strict = new PushSender(new PushProperties(SENDER_PUBLIC, SENDER_PRIVATE, "mailto:a@b.c"), new WebhookTargets(), clock);

        assertThat(strict.send(browser, "{}")).isTrue();
        assertThat(body).isNull();
    }

    @Test
    void wrongKeysStopTheStartUp() {
        assertThatThrownBy(() -> sender("abc", SENDER_PRIVATE)).isInstanceOf(IllegalStateException.class).hasMessageContaining("illisibles");
        assertThatThrownBy(() -> sender(BROWSER_PUBLIC, SENDER_PRIVATE)).isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("ne correspond pas");
        assertThat(new PushProperties("", "", "").configured()).isFalse();
        assertThat(new PushProperties(SENDER_PUBLIC, null, null).configured()).isFalse();
    }
}
