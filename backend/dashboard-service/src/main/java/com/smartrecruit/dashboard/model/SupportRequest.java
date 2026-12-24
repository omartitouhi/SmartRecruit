package com.smartrecruit.dashboard.model;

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

/** Question sent to the support (BE-SUP-01). */
@Entity
@Table(name = "support_requests", indexes = @Index(name = "idx_support_request_author", columnList = "authorId"))
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class SupportRequest {

    @Id
    private UUID id;

    @Column(nullable = false)
    private UUID authorId;

    @Column(nullable = false, length = 20)
    private String authorRole;

    @Column(nullable = false, length = 150)
    private String subject;

    @Column(nullable = false, length = 3000)
    private String message;

    /** OPEN, IN_PROGRESS or RESOLVED. */
    @Column(nullable = false, length = 20)
    private String status;

    @Column(length = 3000)
    private String reply;

    private Instant createdAt;

    private Instant repliedAt;
}
