package com.smartrecruit.job.model;

import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Index;
import jakarta.persistence.Table;
import jakarta.persistence.UniqueConstraint;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.time.Instant;
import java.util.UUID;

/** A candidate of the talent search invited to apply to an offer, at most once per offer (FE-COMP-07, FE-REC-04). */
@Entity
@Table(name = "job_invitations",
        uniqueConstraints = @UniqueConstraint(name = "uk_job_invitation", columnNames = {"jobId", "candidateId"}),
        indexes = @Index(name = "idx_job_invitations_candidate", columnList = "candidateId"))
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class JobInvitation {

    @Id
    private UUID id;

    private UUID jobId;

    private UUID candidateId;

    private Instant invitedAt;
}
