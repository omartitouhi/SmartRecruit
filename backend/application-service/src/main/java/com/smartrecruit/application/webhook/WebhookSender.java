package com.smartrecruit.application.webhook;

import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.time.Clock;
import java.time.Duration;
import java.util.HexFormat;

/** Sends one signed POST. Redirects are not followed: they would escape {@link WebhookTargets}. */
@Component
@RequiredArgsConstructor
public class WebhookSender {

    record Result(boolean ok, String detail) {
    }

    private final HttpClient client = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5))
            .followRedirects(HttpClient.Redirect.NEVER).build();
    private final WebhookTargets targets;
    private final Clock clock;

    Result send(String url, String secret, String event, String payload) {
        if (!targets.isAllowed(url)) {
            return new Result(false, "Adresse refusée ou introuvable");
        }
        String timestamp = Long.toString(clock.instant().getEpochSecond());
        HttpRequest request = HttpRequest.newBuilder(URI.create(url)).timeout(Duration.ofSeconds(10))
                .header("Content-Type", "application/json")
                .header("X-SmartRecruit-Event", event)
                .header("X-SmartRecruit-Timestamp", timestamp)
                .header("X-SmartRecruit-Signature", "sha256=" + sign(secret, timestamp, payload))
                .POST(HttpRequest.BodyPublishers.ofString(payload)).build();
        try {
            int status = client.send(request, HttpResponse.BodyHandlers.discarding()).statusCode();
            return new Result(status >= 200 && status < 300, "HTTP " + status);
        } catch (IOException e) {
            return new Result(false, "Connexion impossible");
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            return new Result(false, "Envoi interrompu");
        }
    }

    /** {@code hex(HMAC-SHA256(secret, timestamp + "." + body))}: the timestamp lets the receiver refuse an old copy. */
    static String sign(String secret, String timestamp, String payload) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(secret.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
            return HexFormat.of().formatHex(mac.doFinal((timestamp + "." + payload).getBytes(StandardCharsets.UTF_8)));
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException("HmacSHA256 indisponible", e);
        }
    }
}
