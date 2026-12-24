package com.smartrecruit.application.webhook;

import com.smartrecruit.application.calendar.TokenCipher;
import com.smartrecruit.application.client.CompanyDirectoryClient;
import com.smartrecruit.application.client.CompanyDirectoryClient.CompanySummary;
import com.smartrecruit.application.exception.ApiException;
import com.smartrecruit.application.model.Application;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.ObjectMapper;

import java.security.SecureRandom;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/** BE-API-02: outgoing webhook of a company, set by its owners, and the queue of its events. */
@Slf4j
@Service
@RequiredArgsConstructor
public class WebhookService {

    public static final String APPLICATION_RECEIVED = "application.received";
    public static final String APPLICATION_STATUS_CHANGED = "application.status_changed";

    /** Delays before the three retries; the delivery fails after the last one. */
    static final List<Duration> RETRIES = List.of(Duration.ofMinutes(1), Duration.ofMinutes(10), Duration.ofHours(1));

    private static final SecureRandom RANDOM = new SecureRandom();

    /** {@code secret}: only in the answer to a new address. */
    public record WebhookView(String url, Instant createdAt, String secret) {
    }

    public record DeliveryView(UUID id, String event, String status, int attempts, String lastResult, Instant createdAt) {
    }

    private final WebhookRepository webhooks;
    private final WebhookDeliveryRepository deliveries;
    private final WebhookTargets targets;
    private final WebhookSender sender;
    private final CompanyDirectoryClient companies;
    private final TokenCipher cipher;
    private final ObjectMapper json;
    private final Clock clock;

    /** @throws ApiException 404 when the company has none */
    public WebhookView get(UUID ownerId) {
        return webhooks.findById(companyOf(ownerId)).map(hook -> new WebhookView(hook.getUrl(), hook.getCreatedAt(), null))
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "Aucun webhook"));
    }

    /** Replaces the address; every new address has a new secret. */
    public WebhookView set(UUID ownerId, String url) {
        UUID companyId = companyOf(ownerId);
        if (!targets.isAllowed(url)) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "L'adresse doit commencer par https:// et désigner un serveur public");
        }
        byte[] bytes = new byte[32];
        RANDOM.nextBytes(bytes);
        String secret = "whsec_" + java.util.HexFormat.of().formatHex(bytes);
        Webhook hook = webhooks.save(Webhook.builder().companyId(companyId).url(url).secret(cipher.encrypt(secret)).createdAt(clock.instant()).build());
        return new WebhookView(hook.getUrl(), hook.getCreatedAt(), secret);
    }

    @Transactional
    public void remove(UUID ownerId) {
        UUID companyId = companyOf(ownerId);
        webhooks.deleteById(companyId);
        deliveries.deleteByCompanyId(companyId);
    }

    public List<DeliveryView> deliveries(UUID ownerId) {
        return deliveries.findTop20ByCompanyIdOrderByCreatedAtDesc(companyOf(ownerId)).stream()
                .map(d -> new DeliveryView(d.getId(), d.getEvent(), d.getStatus(), d.getAttempts(), d.getLastResult(), d.getCreatedAt())).toList();
    }

    /** Queues an event; best effort, a failure never fails the application. Ids only: the details are read through the public API. */
    public void emit(String event, Application application) {
        try {
            if (application.getCompanyId() == null || !webhooks.existsById(application.getCompanyId())) {
                return;
            }
            UUID id = UUID.randomUUID();
            Instant now = clock.instant();
            Map<String, Object> body = new LinkedHashMap<>();
            body.put("id", id.toString());
            body.put("event", event);
            body.put("createdAt", now.toString());
            body.put("data", Map.of("applicationId", application.getId().toString(), "jobId", application.getJobId().toString(),
                    "status", application.getStatus().name()));
            deliveries.save(WebhookDelivery.builder().id(id).companyId(application.getCompanyId()).event(event)
                    .payload(json.writeValueAsString(body)).status("PENDING").createdAt(now).nextAttemptAt(now).build());
        } catch (RuntimeException e) {
            log.warn("Webhook {} non enregistré pour la candidature {} : {}", event, application.getId(), e.getMessage());
        }
    }

    /** ponytail: one instance sends; with several replicas an event could be sent twice, receivers have its id. */
    public void sendDue() {
        for (WebhookDelivery delivery : deliveries.findTop50ByNextAttemptAtLessThanEqualOrderByNextAttemptAtAsc(clock.instant())) {
            Webhook hook = webhooks.findById(delivery.getCompanyId()).orElse(null);
            if (hook == null) {
                deliveries.delete(delivery);
                continue;
            }
            WebhookSender.Result result = attempt(hook, delivery);
            delivery.setAttempts(delivery.getAttempts() + 1);
            delivery.setLastResult(result.detail().length() > 200 ? result.detail().substring(0, 200) : result.detail());
            if (result.ok()) {
                delivery.setStatus("DELIVERED");
                delivery.setNextAttemptAt(null);
            } else if (delivery.getAttempts() > RETRIES.size()) {
                delivery.setStatus("FAILED");
                delivery.setNextAttemptAt(null);
            } else {
                delivery.setNextAttemptAt(clock.instant().plus(RETRIES.get(delivery.getAttempts() - 1)));
            }
            deliveries.save(delivery);
        }
    }

    /** The history is kept 30 days. */
    @Transactional
    public void purge() {
        deliveries.deleteByCreatedAtBefore(clock.instant().minus(Duration.ofDays(30)));
    }

    private WebhookSender.Result attempt(Webhook hook, WebhookDelivery delivery) {
        try {
            return sender.send(hook.getUrl(), cipher.decrypt(hook.getSecret()), delivery.getEvent(), delivery.getPayload());
        } catch (IllegalStateException e) {
            return new WebhookSender.Result(false, "Secret illisible : enregistrez de nouveau l'adresse");
        }
    }

    private UUID companyOf(UUID ownerId) {
        CompanySummary company = companies.findByMember(ownerId)
                .orElseThrow(() -> new ApiException(HttpStatus.FORBIDDEN, "Rejoignez d'abord une entreprise"));
        if (!company.isOwner()) {
            throw new ApiException(HttpStatus.FORBIDDEN, "Réservé aux propriétaires de l'entreprise");
        }
        return company.id();
    }
}
