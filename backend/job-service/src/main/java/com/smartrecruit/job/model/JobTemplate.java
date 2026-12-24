package com.smartrecruit.job.model;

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

/** Offer kept as a starting point for the next ones, shared by the company (BE-JOB-13). */
@Entity
@Table(name = "job_templates", indexes = @Index(name = "idx_job_template_company", columnList = "companyId"))
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class JobTemplate {

    @Id
    private UUID id;

    private UUID companyId;

    @Column(length = 150)
    private String name;

    /** The offer as the API returned it (JSON): a snapshot, later changes of the offer do not reach it. */
    @Column(length = 200000)
    private String content;

    private UUID createdBy;

    private Instant createdAt;
}
