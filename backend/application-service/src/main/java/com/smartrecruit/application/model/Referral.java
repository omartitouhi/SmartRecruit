package com.smartrecruit.application.model;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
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

/** Someone a recruiter recommended for an offer of their company (BE-APP-10), at most once per offer. */
@Entity
@Table(name = "referrals", uniqueConstraints = @UniqueConstraint(name = "uk_referral_job_email", columnNames = {"jobId", "email"}))
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class Referral {

    @Id
    private UUID id;

    private UUID jobId;

    private UUID companyId;

    /** In lower case. */
    @Column(length = 254)
    private String email;

    @Column(length = 1000)
    private String message;

    private UUID referrerId;

    private Instant createdAt;

    /** Application made by this person, null until they apply. */
    private UUID applicationId;
}
