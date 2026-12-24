package com.smartrecruit.application.webhook;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Index;
import jakarta.persistence.Table;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.time.Instant;
import java.util.UUID;

/** One event to send; {@code nextAttemptAt} is null once it is delivered or given up. */
@Entity
@Table(name = "webhook_deliveries", indexes = {
        @Index(name = "idx_webhook_deliveries_due", columnList = "nextAttemptAt"),
        @Index(name = "idx_webhook_deliveries_company", columnList = "companyId")})
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class WebhookDelivery {

    @Id
    private UUID id;

    @Column(nullable = false)
    private UUID companyId;

    @Column(nullable = false, length = 50)
    private String event;

    @Column(nullable = false, length = 2000)
    private String payload;

    /** PENDING, DELIVERED or FAILED. */
    @Column(nullable = false, length = 20)
    private String status;

    private int attempts;

    /** HTTP status or error of the last attempt. */
    @Column(length = 200)
    private String lastResult;

    private Instant createdAt;

    private Instant nextAttemptAt;
}
