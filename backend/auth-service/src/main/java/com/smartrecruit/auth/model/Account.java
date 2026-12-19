package com.smartrecruit.auth.model;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Id;
import jakarta.persistence.PrePersist;
import jakarta.persistence.PreUpdate;
import jakarta.persistence.Table;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.time.Instant;
import java.util.UUID;

/**
 * Field-for-field match of the {@code Account} entity in {@code DATA_MODEL.md} (§3.1).
 * {@code passwordHash} must never be serialized in an API response — see
 * {@link com.smartrecruit.auth.dto.AccountResponse}.
 */
@Entity
@Table(name = "accounts")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class Account {

    @Id
    private UUID id;

    @Column(nullable = false, unique = true)
    private String email;

    @Column(nullable = false)
    private String passwordHash;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false)
    private Role role;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false)
    private AccountStatus status;

    /**
     * BE-AUTH-08. The column defaults to {@code true} so accounts created before the feature stay usable;
     * only a sign-up with verification required starts {@code false}.
     */
    @Builder.Default
    @Column(nullable = false, columnDefinition = "boolean default true")
    private boolean emailVerified = true;

    private Instant createdAt;

    private Instant updatedAt;

    // Brute-force protection state (BE-AUTH-02), internal to auth_db and never exposed.
    private int failedLoginAttempts;

    private Instant firstFailedLoginAt;

    private Instant lockedUntil;

    /**
     * BE-SEC-06: last sign-in or token refresh. Nullable: accounts created before the feature get the
     * time of the first purge run (never their creation date), so nobody is warned nor purged right
     * after deployment.
     */
    private Instant lastActivityAt;

    /** BE-SEC-06: when the "données supprimées dans 30 jours" email was sent; cleared by any new activity. */
    private Instant inactivityWarnedAt;

    public boolean isLocked(Instant now) {
        return lockedUntil != null && lockedUntil.isAfter(now);
    }

    @PrePersist
    void onCreate() {
        if (id == null) {
            id = UUID.randomUUID();
        }
        Instant now = Instant.now();
        createdAt = now;
        updatedAt = now;
        if (lastActivityAt == null) {
            lastActivityAt = now;
        }
    }

    /** BE-SEC-06: the candidate used the platform, the inactivity cycle starts over. */
    public void markActive(Instant now) {
        lastActivityAt = now;
        inactivityWarnedAt = null;
    }

    @PreUpdate
    void onUpdate() {
        updatedAt = Instant.now();
    }
}
