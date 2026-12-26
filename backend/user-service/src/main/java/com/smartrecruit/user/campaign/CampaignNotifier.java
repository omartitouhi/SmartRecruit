package com.smartrecruit.user.campaign;

import com.smartrecruit.user.gdpr.GdprErasureProperties;
import com.smartrecruit.user.security.InternalIdentityVerifier;
import com.smartrecruit.user.tracing.TraceFilter;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;

import java.net.http.HttpClient;
import java.time.Duration;
import java.util.Collection;
import java.util.Map;
import java.util.UUID;

/** {@code POST /internal/v1/notifications} of application-service. Best effort: the message itself is already saved. */
@Slf4j
@Component
public class CampaignNotifier {

    private static final int MAX_MESSAGE = 255;

    private final RestClient applicationService;
    private final InternalIdentityVerifier signer;

    public CampaignNotifier(GdprErasureProperties properties, InternalIdentityVerifier signer) {
        HttpClient httpClient = HttpClient.newBuilder().version(HttpClient.Version.HTTP_1_1)
                .connectTimeout(Duration.ofSeconds(3)).build();
        JdkClientHttpRequestFactory requestFactory = new JdkClientHttpRequestFactory(httpClient);
        requestFactory.setReadTimeout(Duration.ofSeconds(10));
        this.applicationService = TraceFilter.restClient().baseUrl(properties.applicationServiceUri()).requestFactory(requestFactory).build();
        this.signer = signer;
    }

    /** @param users 500 at most, the limit of the endpoint and of a list */
    public void notify(Collection<UUID> users, String type, String message, String link) {
        try {
            applicationService.post().uri("/internal/v1/notifications").headers(signer::addServiceIdentity)
                    .body(Map.of("userIds", users, "type", type, "link", link,
                            "message", message.length() > MAX_MESSAGE ? message.substring(0, MAX_MESSAGE - 1) + "…" : message))
                    .retrieve().toBodilessEntity();
        } catch (RuntimeException e) {
            log.warn("Notification {} non envoyée à {} compte(s) ({})", type, users.size(), e.getClass().getSimpleName());
        }
    }
}
