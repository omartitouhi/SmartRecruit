package com.smartrecruit.auth.oauth;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import jakarta.persistence.UniqueConstraint;
import lombok.AllArgsConstructor;
import lombok.Getter;
import lombok.NoArgsConstructor;

import java.time.Instant;
import java.util.UUID;

/** Google or LinkedIn user linked to an account (BE-AUTH-07). */
@Entity
@Table(name = "oauth_identities", uniqueConstraints = @UniqueConstraint(name = "uk_oauth_identity", columnNames = {"provider", "subject"}))
@Getter
@NoArgsConstructor
@AllArgsConstructor
public class OAuthIdentity {

    @Id
    private UUID id;

    @Column(nullable = false, length = 20)
    private String provider;

    /** {@code sub} of the provider: unlike the email, it never changes. */
    @Column(nullable = false)
    private String subject;

    @Column(nullable = false)
    private UUID accountId;

    private Instant linkedAt;
}
