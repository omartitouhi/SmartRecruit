package com.smartrecruit.dashboard.control;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;

import java.time.Instant;
import java.util.UUID;

/** BE-CTRL-02: short message shown at the top of every page during a period. */
@Entity
@Table(name = "announcements")
@Getter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class Announcement {

    public enum Tone { INFO, WARNING }

    /** {@code ALL} includes the visitors without an account. */
    public enum Audience { ALL, CANDIDATE, RECRUITER }

    @Id
    private UUID id;

    @Column(nullable = false, length = 300)
    private String message;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 10)
    private Tone tone;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 20)
    private Audience audience;

    @Column(nullable = false)
    private Instant startsAt;

    /** Null: until an admin removes it. */
    private Instant endsAt;
}
