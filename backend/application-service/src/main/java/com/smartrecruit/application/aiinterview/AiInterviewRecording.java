package com.smartrecruit.application.aiinterview;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Index;
import jakarta.persistence.Table;
import lombok.AllArgsConstructor;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.time.Instant;
import java.util.UUID;

/** Voice of a candidate for one answer, encrypted by {@link AiInterviewRecordings}. */
@Entity
@Table(name = "ai_interview_recordings", indexes = @Index(name = "ix_ai_interview_recordings_application", columnList = "applicationId"))
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
public class AiInterviewRecording {

    @Id
    private UUID id;

    @Column(nullable = false)
    private UUID applicationId;

    @Column(nullable = false, length = 20)
    private String contentType;

    @Column(columnDefinition = "bytea", nullable = false)
    private byte[] content;

    @Column(nullable = false)
    private Instant storedAt;
}
