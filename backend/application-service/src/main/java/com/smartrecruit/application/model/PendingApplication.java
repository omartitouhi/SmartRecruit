package com.smartrecruit.application.model;

import com.smartrecruit.application.dto.ApplyRequest;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import jakarta.persistence.UniqueConstraint;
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

/** Application waiting for the candidate to verify their email (BE-APP-11). */
@Entity
@Table(name = "pending_applications", uniqueConstraints = @UniqueConstraint(name = "uk_pending_applications_candidate_job",
        columnNames = {"candidate_id", "job_id"}))
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class PendingApplication {

    @Id
    private UUID id;

    @Column(nullable = false)
    private UUID candidateId;

    @Column(nullable = false)
    private UUID jobId;

    @Column(length = 5000)
    private String coverLetter;

    @JdbcTypeCode(SqlTypes.JSON)
    @Column(nullable = false)
    private List<ApplyRequest.Answer> answers;

    /** BE-DASH-06. */
    @Enumerated(EnumType.STRING)
    @Column(length = 20)
    private ApplicationSource source;

    @Column(nullable = false)
    private Instant createdAt;

    public ApplyRequest toRequest() {
        return new ApplyRequest(jobId, coverLetter, answers, source);
    }
}
