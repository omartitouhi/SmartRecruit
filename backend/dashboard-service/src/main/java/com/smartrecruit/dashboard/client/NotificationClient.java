package com.smartrecruit.dashboard.client;

import com.smartrecruit.dashboard.security.InternalIdentityVerifier;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;

import java.time.Clock;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/** {@code POST /internal/v1/notifications} of application-service. Best effort: never fails the caller. */
@Slf4j
@Component
public class NotificationClient {

    private final RestClient client;

    public NotificationClient(ServiceEndpointsProperties endpoints, InternalIdentityVerifier signer, Clock clock) {
        this.client = ServiceRestClients.create(endpoints.applicationServiceUri(), signer, clock);
    }

    public void notify(UUID userId, String type, String message, String link) {
        try {
            client.post().uri("/internal/v1/notifications")
                    .body(Map.of("userIds", List.of(userId), "type", type, "message", message, "link", link))
                    .retrieve().toBodilessEntity();
        } catch (RestClientException e) {
            log.warn("Notification {} non envoyée : {}", type, e.getMessage());
        }
    }
}
