package com.smartrecruit.application.offer;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Index;
import jakarta.persistence.Table;
import lombok.AllArgsConstructor;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.time.Instant;
import java.util.UUID;

/** Signed letter or document of a new hire, encrypted by {@link HiringDocuments}; in its own table, never read by the lists. */
@Entity
@Table(name = "hiring_documents", indexes = @Index(name = "ix_hiring_documents_candidate", columnList = "candidateId"))
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
public class HiringDocument {

    /** The offer letter or the onboarding item. */
    @Id
    private UUID ownerId;

    @Column(nullable = false)
    private UUID candidateId;

    @Column(nullable = false, length = 20)
    private String contentType;

    @Column(columnDefinition = "bytea", nullable = false)
    private byte[] content;

    @Column(nullable = false)
    private Instant storedAt;
}
