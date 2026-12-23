package com.smartrecruit.application.push;

import com.smartrecruit.application.exception.ApiException;
import com.smartrecruit.application.webhook.WebhookTargets;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.scheduling.annotation.Async;
import org.springframework.stereotype.Service;
import org.springframework.transaction.event.TransactionalEventListener;
import tools.jackson.databind.ObjectMapper;

import java.security.GeneralSecurityException;
import java.time.Clock;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/** BE-NOTIF-03: the in-app notifications are also pushed to the browsers that asked for them. */
@Service
@RequiredArgsConstructor
public class PushService {

    /** Browsers of one account; the oldest one leaves when there are more. */
    static final int MAX_BROWSERS = 10;
    private static final int AUTH_LENGTH = 16;

    private final PushSubscriptionRepository subscriptions;
    private final PushSender sender;
    private final PushProperties properties;
    private final WebhookTargets targets;
    private final ObjectMapper json;
    private final Clock clock;

    /** @return null when push is not configured */
    public String publicKey() {
        return properties.configured() ? properties.publicKey() : null;
    }

    /** Idempotent. A browser belongs to one account: the last one that asked. */
    public void subscribe(UUID userId, String endpoint, String p256dh, String auth) {
        if (!properties.configured()) {
            throw new ApiException(HttpStatus.SERVICE_UNAVAILABLE, "Les notifications push ne sont pas configurées");
        }
        if (!readable(p256dh, auth) || !targets.isAllowed(endpoint)) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "Abonnement push invalide");
        }
        subscriptions.save(new PushSubscription(endpoint, userId, p256dh, auth, clock.instant()));
        List<PushSubscription> all = subscriptions.findByUserIdOrderByCreatedAtDesc(userId);
        if (all.size() > MAX_BROWSERS) {
            subscriptions.deleteAll(all.subList(MAX_BROWSERS, all.size()));
        }
    }

    private static boolean readable(String p256dh, String auth) {
        try {
            WebPushCrypto.publicKey(WebPushCrypto.decode(p256dh));
            return WebPushCrypto.decode(auth).length == AUTH_LENGTH;
        } catch (GeneralSecurityException | IllegalArgumentException e) {
            return false;
        }
    }

    @Async
    @TransactionalEventListener(fallbackExecution = true)
    public void push(NotificationCreated notification) {
        if (!properties.configured()) {
            return;
        }
        Map<String, String> content = new LinkedHashMap<>();
        content.put("message", notification.message());
        content.put("link", notification.link());
        String payload = json.writeValueAsString(content);
        for (PushSubscription subscription : subscriptions.findByUserIdOrderByCreatedAtDesc(notification.userId())) {
            if (!sender.send(subscription, payload)) {
                subscriptions.deleteById(subscription.getEndpoint());
            }
        }
    }
}
