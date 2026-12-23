package com.smartrecruit.job.client;

import com.smartrecruit.job.security.InternalIdentityVerifier;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;

import java.time.Clock;
import java.util.ArrayList;
import java.util.Collection;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/** {@code POST /internal/v1/notifications} of application-service. Best effort: never fails the caller. */
@Slf4j
@Component
public class NotificationClient {

    /** Limit of the endpoint. */
    private static final int BATCH = 500;

    private final RestClient client;

    public NotificationClient(ServiceEndpointsProperties endpoints, InternalIdentityVerifier signer, Clock clock) {
        this.client = ServiceRestClients.create(endpoints.applicationServiceUri(), signer, clock);
    }

    /**
     * @return false when nobody could be notified, so that the caller may try again.
     * ponytail: true as soon as one batch of 500 went through, a retry would notify those accounts twice.
     */
    public boolean notify(Collection<UUID> userIds, String type, String message, String link) {
        List<UUID> recipients = new ArrayList<>(new HashSet<>(userIds));
        boolean sent = recipients.isEmpty();
        for (int from = 0; from < recipients.size(); from += BATCH) {
            List<UUID> batch = recipients.subList(from, Math.min(from + BATCH, recipients.size()));
            try {
                client.post().uri("/internal/v1/notifications")
                        .body(Map.of("userIds", batch, "type", type, "message", message, "link", link))
                        .retrieve().toBodilessEntity();
                sent = true;
            } catch (RuntimeException e) {
                log.warn("Notification {} non envoyée à {} compte(s) : {}", type, batch.size(), e.getMessage());
            }
        }
        return sent;
    }
}
