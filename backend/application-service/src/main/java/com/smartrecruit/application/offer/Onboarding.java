package com.smartrecruit.application.offer;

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
import java.time.LocalDate;
import java.util.UUID;

/** Arrival of a candidate who signed (BE-OFFER-04). */
@Entity
@Table(name = "onboardings", indexes = {@Index(name = "ix_onboardings_company", columnList = "companyId"),
        @Index(name = "ix_onboardings_candidate", columnList = "candidateId")})
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class Onboarding {

    /** The one of the signed offer letter. */
    @Id
    private UUID id;

    @Column(nullable = false)
    private UUID applicationId;

    @Column(nullable = false)
    private UUID jobId;

    @Column(nullable = false)
    private UUID companyId;

    @Column(nullable = false)
    private UUID candidateId;

    /** Recruiter who prepared the offer; with the owners, the only one to read the documents. */
    @Column(nullable = false)
    private UUID responsibleId;

    @Column(nullable = false, length = 200)
    private String jobTitle;

    @Column(nullable = false)
    private LocalDate startDate;

    @Column(nullable = false)
    private Instant createdAt;
}
