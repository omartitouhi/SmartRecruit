package com.smartrecruit.user.audit;

import com.smartrecruit.user.config.ServicesProperties;
import com.smartrecruit.user.messaging.MessageBus;
import com.smartrecruit.user.security.InternalIdentityVerifier;
import com.smartrecruit.user.tracing.TraceFilter;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.MediaType;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.scheduling.annotation.Async;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;

import java.net.http.HttpClient;
import java.time.Duration;
import java.util.UUID;

/**
 * Tells dashboard-service that a recruiter or admin looked at candidate data, through RabbitMQ or, without broker, over
 * HTTP (BE-OPS-13). Asynchronous: a failure is logged without personal data and never reaches the user's request.
 */
@Slf4j
@Component
public class AuditEmitter {

    private static final String RESOURCE_TYPE = "CANDIDATE";

    /** Actor of the actions taken by the platform itself, e.g. the inactivity purge (BE-SEC-06): the nil UUID. */
    public static final UUID SYSTEM_ACTOR = new UUID(0, 0);

    private record AuditEvent(UUID actorId, AuditAction action, String resourceType, UUID resourceId) {
    }

    private final RestClient dashboardService;
    private final InternalIdentityVerifier signer;
    private final MessageBus bus;

    public AuditEmitter(ServicesProperties properties, InternalIdentityVerifier signer, MessageBus bus) {
        HttpClient httpClient = HttpClient.newBuilder().version(HttpClient.Version.HTTP_1_1)
                .connectTimeout(Duration.ofSeconds(2)).build();
        JdkClientHttpRequestFactory requestFactory = new JdkClientHttpRequestFactory(httpClient);
        requestFactory.setReadTimeout(Duration.ofSeconds(3));
        this.dashboardService = TraceFilter.restClient().baseUrl(properties.dashboardServiceUri())
                .requestFactory(requestFactory).build();
        this.signer = signer;
        this.bus = bus;
    }

    @Async
    public void emit(UUID actorId, AuditAction action, UUID candidateId) {
        send(actorId, action, RESOURCE_TYPE, candidateId);
    }

    @Async
    public void emit(UUID actorId, AuditAction action, String resourceType, UUID resourceId) {
        send(actorId, action, resourceType, resourceId);
    }

    private void send(UUID actorId, AuditAction action, String resourceType, UUID resourceId) {
        AuditEvent event = new AuditEvent(actorId, action, resourceType, resourceId);
        if (bus.publish("audit.recorded", event)) {
            return;
        }
        try {
            dashboardService.post()
                    .uri("/internal/v1/audit-events")
                    .headers(signer::addServiceIdentity)
                    .contentType(MediaType.APPLICATION_JSON)
                    .body(event)
                    .retrieve()
                    .toBodilessEntity();
        } catch (RuntimeException e) {
            log.warn("Événement d'audit {} non transmis à dashboard-service ({})", action, e.getClass().getSimpleName());
        }
    }
}
