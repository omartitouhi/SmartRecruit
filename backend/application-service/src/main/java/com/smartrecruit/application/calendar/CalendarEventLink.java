package com.smartrecruit.application.calendar;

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

import java.time.Instant;
import java.util.UUID;

/** The event created in a recruiter's calendar for an interview (BE-INT-04), to update or delete it later. */
@Entity
@Table(name = "calendar_event_links",
        uniqueConstraints = @UniqueConstraint(columnNames = {"applicationId", "userId", "provider"}))
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class CalendarEventLink {

    @Id
    private UUID id;

    @Column(nullable = false)
    private UUID applicationId;

    @Column(nullable = false)
    private UUID userId;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 20)
    private CalendarProvider provider;

    @Column(nullable = false, length = 1024)
    private String externalEventId;

    private Instant syncedAt;
}
