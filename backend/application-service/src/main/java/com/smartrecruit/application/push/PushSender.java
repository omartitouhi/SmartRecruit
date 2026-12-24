package com.smartrecruit.application.push;

import com.smartrecruit.application.webhook.WebhookTargets;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Component;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.PrivateKey;
import java.security.SecureRandom;
import java.security.Signature;
import java.time.Clock;
import java.time.Duration;

/** Sends one encrypted message to the push service of a browser, signed with the VAPID key (RFC 8030, 8291, 8292). */
@Slf4j
@Component
public class PushSender {

    private static final SecureRandom RANDOM = new SecureRandom();
    private static final Duration TOKEN_LIFE = Duration.ofHours(12);
    /** How long the push service keeps the message for a browser that is off. */
    private static final Duration KEPT = Duration.ofDays(1);

    private final HttpClient client = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5))
            .followRedirects(HttpClient.Redirect.NEVER).build();
    private final PushProperties properties;
    private final WebhookTargets targets;
    private final Clock clock;
    private final PrivateKey key;

    /** @throws IllegalStateException at start-up when the keys are unreadable or do not match */
    public PushSender(PushProperties properties, WebhookTargets targets, Clock clock) {
        this.properties = properties;
        this.targets = targets;
        this.clock = clock;
        this.key = properties.configured() ? readKey(properties) : null;
    }

    private static PrivateKey readKey(PushProperties properties) {
        try {
            PrivateKey key = WebPushCrypto.privateKey(WebPushCrypto.decode(properties.privateKey()));
            Signature check = Signature.getInstance("SHA256withECDSAinP1363Format");
            check.initVerify(WebPushCrypto.publicKey(WebPushCrypto.decode(properties.publicKey())));
            check.update((byte) 'x');
            if (check.verify(WebPushCrypto.sign(key, "x"))) {
                return key;
            }
        } catch (GeneralSecurityException | IllegalArgumentException e) {
            throw new IllegalStateException("Clés VAPID illisibles (push.public-key, push.private-key)", e);
        }
        throw new IllegalStateException("La clé publique VAPID ne correspond pas à la clé privée");
    }

    /** Best effort. @return false when the browser is no longer subscribed: the subscription must be deleted */
    boolean send(PushSubscription subscription, String payload) {
        if (!targets.isAllowed(subscription.getEndpoint())) {
            log.warn("Push non envoyé : adresse refusée ou introuvable");
            return true;
        }
        try {
            byte[] salt = new byte[16];
            RANDOM.nextBytes(salt);
            byte[] body = WebPushCrypto.encrypt(payload.getBytes(StandardCharsets.UTF_8), WebPushCrypto.decode(subscription.getP256dh()),
                    WebPushCrypto.decode(subscription.getAuth()), WebPushCrypto.newKeyPair(), salt);
            URI endpoint = URI.create(subscription.getEndpoint());
            HttpRequest request = HttpRequest.newBuilder(endpoint).timeout(Duration.ofSeconds(10))
                    .header("Authorization", "vapid t=" + token(endpoint) + ", k=" + properties.publicKey())
                    .header("Content-Encoding", "aes128gcm")
                    .header("Content-Type", "application/octet-stream")
                    .header("TTL", Long.toString(KEPT.toSeconds()))
                    .POST(HttpRequest.BodyPublishers.ofByteArray(body)).build();
            int status = client.send(request, HttpResponse.BodyHandlers.discarding()).statusCode();
            if (status == 404 || status == 410) {
                return false;
            }
            if (status >= 300) {
                log.warn("Push refusé par {} : HTTP {}", endpoint.getHost(), status);
            }
        } catch (IOException | GeneralSecurityException e) {
            log.warn("Push non envoyé : {}", e.getMessage());
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
        return true;
    }

    private String token(URI endpoint) throws GeneralSecurityException {
        String claims = "{\"aud\":\"%s://%s\",\"exp\":%d,\"sub\":\"%s\"}".formatted(endpoint.getScheme(), endpoint.getAuthority(),
                clock.instant().plus(TOKEN_LIFE).getEpochSecond(), properties.subject());
        String content = WebPushCrypto.encode("{\"typ\":\"JWT\",\"alg\":\"ES256\"}".getBytes(StandardCharsets.UTF_8))
                + "." + WebPushCrypto.encode(claims.getBytes(StandardCharsets.UTF_8));
        return content + "." + WebPushCrypto.encode(WebPushCrypto.sign(key, content));
    }
}
