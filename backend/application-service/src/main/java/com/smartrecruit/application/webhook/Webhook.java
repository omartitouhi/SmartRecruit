package com.smartrecruit.application.webhook;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.time.Instant;
import java.util.UUID;

/** Address told about the applications of a company (BE-API-02), one per company. */
@Entity
@Table(name = "webhooks")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class Webhook {

    @Id
    private UUID companyId;

    @Column(nullable = false, length = 500)
    private String url;

    /** Signing secret, encrypted like the calendar tokens. */
    @Column(nullable = false, length = 500)
    private String secret;

    private Instant createdAt;
}
