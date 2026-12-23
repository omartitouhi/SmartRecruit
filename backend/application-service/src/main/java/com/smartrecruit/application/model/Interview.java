package com.smartrecruit.application.model;

import jakarta.persistence.Column;
import jakarta.persistence.Embeddable;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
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
 * Interview planned for an application in {@code INTERVIEW} (EXT-APP-02). Embedded in
 * {@link Application}: all columns null means "no interview" and Hibernate reads it back as null.
 */
@Embeddable
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class Interview {

    @Column(name = "interview_scheduled_at")
    private Instant scheduledAt;

    @Column(name = "interview_duration_minutes")
    private Integer durationMinutes;

    @Enumerated(EnumType.STRING)
    @Column(name = "interview_mode")
    private InterviewMode mode;

    /** HR, technical… (BE-INT-05); null on interviews planned before it existed. */
    @Enumerated(EnumType.STRING)
    @Column(name = "interview_type")
    private InterviewType type;

    /** Address, or link of a video call held outside SmartRecruit; optional. */
    @Column(name = "interview_location", length = 500)
    private String location;

    /**
     * BE-INT-01: PROPOSED with {@link #slots} until the candidate picks one (CONFIRMED, {@link #scheduledAt} set);
     * an interview planned directly (EXT-APP-02) is CONFIRMED.
     */
    @Enumerated(EnumType.STRING)
    @Column(name = "interview_status")
    private InterviewStatus status;

    /** Slots proposed to the candidate (BE-INT-01), stored as JSON; null for an interview planned directly. */
    @JdbcTypeCode(SqlTypes.JSON)
    @Column(name = "interview_slots")
    private List<InterviewSlot> slots;

    /** Recruiter who proposed the slots, notified when the candidate confirms (BE-INT-02). */
    @Column(name = "interview_proposed_by")
    private UUID proposedBy;

    /** A date is set and nobody cancelled; an interview from before the slots has no status. */
    public boolean confirmed() {
        return scheduledAt != null && (status == null || status == InterviewStatus.CONFIRMED);
    }

    /** BE-INT-05: a video interview takes place in SmartRecruit, unless it was planned with an external link. */
    public boolean heldInApp() {
        return mode == InterviewMode.VIDEO && (location == null || !location.strip().matches("(?i)https?://\\S+"));
    }

    public int minutes() {
        return durationMinutes == null ? 60 : durationMinutes;
    }
}
