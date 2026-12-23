package com.smartrecruit.application.room;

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

/** Someone connected to the video room of an interview (BE-INT-05), present while {@link #lastSeenAt} is recent. */
@Entity
@Table(name = "interview_room_peers", indexes = @Index(name = "ix_room_peers_application", columnList = "applicationId"))
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class RoomPeer {

    @Id
    private UUID id;

    @Column(nullable = false)
    private UUID applicationId;

    @Column(nullable = false)
    private UUID userId;

    /** The candidate, else a recruiter of the company. */
    private boolean candidate;

    @Column(nullable = false)
    private String displayName;

    private boolean micOn;

    private boolean camOn;

    private boolean sharing;

    @Column(nullable = false)
    private Instant joinedAt;

    @Column(nullable = false)
    private Instant lastSeenAt;
}
