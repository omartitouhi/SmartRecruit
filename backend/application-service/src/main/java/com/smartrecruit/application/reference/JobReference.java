package com.smartrecruit.application.reference;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Id;
import jakarta.persistence.Index;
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
import java.util.Map;
import java.util.UUID;

/** Someone who worked with the candidate, named by them (BE-REF-02), and what they answered (BE-REF-03). */
@Entity
@Table(name = "application_references",
        uniqueConstraints = {@UniqueConstraint(name = "uk_reference_email", columnNames = {"applicationId", "email"}),
                @UniqueConstraint(name = "uk_reference_token", columnNames = "tokenHash")},
        indexes = @Index(name = "ix_references_candidate", columnList = "candidateId"))
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class JobReference {

    public enum Relation { MANAGER, COLLEAGUE, REPORT, CLIENT }

    public enum Criterion { SKILLS, RELIABILITY, TEAMWORK, COMMUNICATION }

    public enum Again { YES, MAYBE, NO }

    /** {@code WAITING} until the answer, a refusal, or the end of the link. */
    public enum Status { WAITING, ANSWERED, REFUSED, EXPIRED }

    /** @param ratings from 1 to 5; a criterion the referee cannot judge is absent */
    public record Answer(Map<Criterion, Integer> ratings, String strengths, String improvements, Again workAgain) {
    }

    @Id
    private UUID id;

    @Column(nullable = false)
    private UUID applicationId;

    @Column(nullable = false)
    private UUID candidateId;

    @Column(nullable = false, length = 120)
    private String name;

    /** Lower case. */
    @Column(nullable = false, length = 254)
    private String email;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 20)
    private Relation relation;

    /** Company where they worked together. */
    @Column(nullable = false, length = 150)
    private String workedAt;

    /** SHA-256 of the token of the link: the token itself is only in the email. */
    @Column(nullable = false, length = 64)
    private String tokenHash;

    @Column(nullable = false)
    private Instant sentAt;

    @Column(nullable = false)
    private Instant expiresAt;

    private Instant answeredAt;

    private Instant refusedAt;

    @JdbcTypeCode(SqlTypes.JSON)
    private Answer answer;

    Status status(Instant now) {
        if (answeredAt != null) {
            return Status.ANSWERED;
        }
        if (refusedAt != null) {
            return Status.REFUSED;
        }
        return expiresAt.isAfter(now) ? Status.WAITING : Status.EXPIRED;
    }
}
