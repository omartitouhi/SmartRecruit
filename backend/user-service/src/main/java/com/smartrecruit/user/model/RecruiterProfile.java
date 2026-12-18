package com.smartrecruit.user.model;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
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
 * Personal profile of a recruiter (BE-COMP-08, {@code DATA_MODEL.md} §3.2). {@code id} equals the
 * {@code accountId} from auth-service (1:1). The phone number is never shown to candidates.
 */
@Entity
@Table(name = "recruiter_profiles")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class RecruiterProfile {

    @Id
    private UUID id;

    @Column(nullable = false, length = 100)
    private String firstName;

    @Column(nullable = false, length = 100)
    private String lastName;

    /** Public http(s) URL of the photo, like {@code Company.logoUrl}. */
    @Column(length = 500)
    private String photoUrl;

    @Column(length = 100)
    private String jobTitle;

    private String phone;

    @Column(length = 300)
    private String linkedinUrl;

    @Column(length = 2000)
    private String bio;

    private Instant createdAt;

    private Instant updatedAt;

    @PrePersist
    void onCreate() {
        Instant now = Instant.now();
        createdAt = now;
        updatedAt = now;
    }

    @PreUpdate
    void onUpdate() {
        updatedAt = Instant.now();
    }
}
