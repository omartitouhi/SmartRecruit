package com.smartrecruit.application.webhook;

import lombok.RequiredArgsConstructor;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Configuration;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.Scheduled;

/** Disabled with {@code webhooks.enabled=false}. */
@Configuration
@EnableScheduling
@ConditionalOnProperty(prefix = "webhooks", name = "enabled", havingValue = "true", matchIfMissing = true)
@RequiredArgsConstructor
public class WebhookScheduler {

    private final WebhookService webhooks;

    @Scheduled(initialDelayString = "15s", fixedDelayString = "${webhooks.interval:15s}")
    public void send() {
        webhooks.sendDue();
    }

    @Scheduled(initialDelayString = "10m", fixedDelayString = "24h")
    public void purge() {
        webhooks.purge();
    }
}
