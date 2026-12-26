package com.smartrecruit.application.reference;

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

/** The company asked the candidate for references on their application (BE-REF-01). */
@Entity
@Table(name = "reference_requests", indexes = @Index(name = "ix_reference_requests_candidate", columnList = "candidateId"))
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class ReferenceRequest {

    @Id
    private UUID applicationId;

    @Column(nullable = false)
    private UUID candidateId;

    /** Recruiter told of the answers. */
    @Column(nullable = false)
    private UUID requestedBy;

    /** Copied, to be told to the referees. */
    @Column(nullable = false, length = 255)
    private String companyName;

    /** Number of references the company would like. */
    private int wanted;

    @Column(nullable = false)
    private Instant requestedAt;
}
