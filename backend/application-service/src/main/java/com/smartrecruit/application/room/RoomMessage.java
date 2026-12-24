package com.smartrecruit.application.room;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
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

/**
 * What goes through the server during a call (BE-INT-05): a WebRTC signal for one peer ({@link #toPeer} set, deleted
 * once received) or a chat message for the whole room ({@link #toPeer} null). Sound and image never do.
 */
@Entity
@Table(name = "interview_room_messages", indexes = @Index(name = "ix_room_messages_application", columnList = "applicationId"))
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class RoomMessage {

    /** Size of a session description with every codec of a browser, with room to spare. */
    public static final int CONTENT_MAX = 30_000;

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false)
    private UUID applicationId;

    @Column(nullable = false)
    private UUID fromPeer;

    private UUID toPeer;

    /** Sender of a chat message, kept because the peer may have left. */
    private String author;

    @Column(nullable = false, length = CONTENT_MAX)
    private String content;

    @Column(nullable = false)
    private Instant sentAt;
}
