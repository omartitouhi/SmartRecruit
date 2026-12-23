package com.smartrecruit.user.model;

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

/** Key of the public API (BE-API-01); only its SHA-256 is stored, and its first characters to recognise it. */
@Entity
@Table(name = "api_keys", indexes = @Index(name = "idx_api_keys_company", columnList = "companyId"))
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class ApiKey {

    @Id
    private UUID id;

    @Column(nullable = false)
    private UUID companyId;

    @Column(nullable = false, length = 100)
    private String name;

    @Column(nullable = false, length = 12)
    private String prefix;

    @Column(nullable = false, length = 64, unique = true)
    private String keyHash;

    private Instant createdAt;

    private Instant lastUsedAt;

    private Instant revokedAt;
}
