package com.smartrecruit.application.calendar;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.time.Instant;
import java.util.UUID;

/**
 * A pending OAuth2 authorization (BE-INT-04): the {@code state} sent to the provider, bound to the recruiter who
 * started it, with the PKCE code verifier. Single use, expires after a few minutes.
 */
@Entity
@Table(name = "calendar_authorizations")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class CalendarAuthorization {

    @Id
    @Column(length = 64)
    private String state;

    @Column(nullable = false)
    private UUID userId;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 20)
    private CalendarProvider provider;

    @Column(nullable = false, length = 128)
    private String codeVerifier;

    @Column(nullable = false)
    private Instant expiresAt;
}
