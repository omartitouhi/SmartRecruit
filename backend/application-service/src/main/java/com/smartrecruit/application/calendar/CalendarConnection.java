package com.smartrecruit.application.calendar;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import jakarta.persistence.UniqueConstraint;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.time.Instant;
import java.util.UUID;

/**
 * A recruiter's connected calendar (BE-INT-04), one per account and provider. Tokens are stored encrypted
 * ({@link TokenCipher}), never returned by the API.
 */
@Entity
@Table(name = "calendar_connections", uniqueConstraints = @UniqueConstraint(columnNames = {"userId", "provider"}))
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class CalendarConnection {

    @Id
    private UUID id;

    @Column(nullable = false)
    private UUID userId;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 20)
    private CalendarProvider provider;

    /** CONNECTED or NEEDS_RECONNECT (refresh refused or access revoked). */
    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 20)
    private CalendarConnectionStatus status;

    /** Address of the connected account, when the provider returned it (id_token). */
    private String accountEmail;

    @Column(length = 16384)
    private String accessTokenEncrypted;

    @Column(length = 16384)
    private String refreshTokenEncrypted;

    private Instant accessTokenExpiresAt;

    private Instant connectedAt;

    private Instant updatedAt;
}
