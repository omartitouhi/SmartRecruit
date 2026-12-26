package com.smartrecruit.application.mentoring;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Id;
import jakarta.persistence.Index;
import jakarta.persistence.Table;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.time.Duration;
import java.time.Instant;
import java.util.UUID;

/** Time offered by a mentor (BE-MENT-01): free until a candidate books it, free again when they give it up. */
@Entity
@Table(name = "mentoring_sessions", indexes = {
        @Index(name = "ix_mentoring_sessions_mentor", columnList = "mentorId, startsAt"),
        @Index(name = "ix_mentoring_sessions_candidate", columnList = "candidateId")})
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class MentoringSession {

    public enum Kind { ADVICE, MOCK_INTERVIEW }

    @Id
    private UUID id;

    @Column(nullable = false)
    private UUID mentorId;

    @Column(nullable = false)
    private Instant startsAt;

    @Column(nullable = false)
    private int durationMinutes;

    /** Null while the slot is free. */
    private UUID candidateId;

    @Enumerated(EnumType.STRING)
    @Column(length = 20)
    private Kind kind;

    /** What the candidate expects from the session. */
    @Column(length = 1000)
    private String goal;

    private Instant bookedAt;

    /** A booked session the mentor called off; a free slot is simply deleted. */
    private Instant cancelledAt;

    private boolean reminded;

    /** What the mentor wrote to the candidate afterwards. */
    @Column(length = 3000)
    private String feedback;

    /** From 1 to 5, by the candidate. */
    private Integer rating;

    @Column(length = 1000)
    private String ratingComment;

    boolean free() {
        return candidateId == null;
    }

    Instant endsAt() {
        return startsAt.plus(Duration.ofMinutes(durationMinutes));
    }

    boolean overlaps(Instant from, Instant to) {
        return startsAt.isBefore(to) && from.isBefore(endsAt());
    }

    void release() {
        candidateId = null;
        kind = null;
        goal = null;
        bookedAt = null;
        reminded = false;
    }
}
