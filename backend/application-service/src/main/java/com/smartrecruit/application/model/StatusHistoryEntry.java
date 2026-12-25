package com.smartrecruit.application.model;

import jakarta.persistence.Column;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Embeddable;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

/**
 * Mirrors the {@code statusHistory} entry shape in {@code DATA_MODEL.md} §3.4
 * (used for the audit trail — BE-ADMIN-03). {@code message} is the explanation addressed to the
 * candidate when a recruiter changes the status (EXT-APP-01).
 */
@Embeddable
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class StatusHistoryEntry {

    @Enumerated(EnumType.STRING)
    private ApplicationStatus status;

    private Instant changedAt;

    private UUID changedBy;

    /** Explanation for the candidate (≤ 2000), null when none was given (EXT-APP-01). */
    @Column(length = 2000)
    private String message;

    /** Only on a REJECTED entry (BE-APP-08); null on those recorded before the reasons existed. */
    @Enumerated(EnumType.STRING)
    private RejectionReason rejectionReason;

    /** Skills of the offer the candidate lacks, only with the reason SKILLS (BE-APP-08). */
    @JdbcTypeCode(SqlTypes.JSON)
    private List<String> missingSkills;

    /** Stage of the pipeline entered with this change (BE-PIPE-02), hiring team only; null outside the stages. */
    @Column(length = 60)
    private String stageName;

    public StatusHistoryEntry(ApplicationStatus status, Instant changedAt, UUID changedBy, String message) {
        this(status, changedAt, changedBy, message, null, null, null);
    }

    public StatusHistoryEntry(ApplicationStatus status, Instant changedAt, UUID changedBy) {
        this(status, changedAt, changedBy, null, null, null, null);
    }
}
