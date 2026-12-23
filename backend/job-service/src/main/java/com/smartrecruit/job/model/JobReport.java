package com.smartrecruit.job.model;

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

/** An offer reported by a candidate (BE-ADMIN-04), once per candidate. */
@Entity
@Table(name = "job_reports",
        uniqueConstraints = @UniqueConstraint(name = "uk_job_report_job_candidate", columnNames = {"jobId", "candidateId"}))
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class JobReport {

    /** Stored as text: ddl-auto=update never extends the CHECK constraint of an enum column. */
    public enum Reason { SCAM, DISCRIMINATION, MISLEADING, INAPPROPRIATE, OTHER }

    @Id
    private UUID id;

    @Column(nullable = false)
    private UUID jobId;

    @Column(nullable = false)
    private UUID candidateId;

    @Column(nullable = false, length = 30)
    private String reason;

    @Column(length = 1000)
    private String comment;

    private Instant createdAt;

    /** Set when an admin withdrew the offer or dismissed the reports; null while it waits. */
    private Instant closedAt;
}
