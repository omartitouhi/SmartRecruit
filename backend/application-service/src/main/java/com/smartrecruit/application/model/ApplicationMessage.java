package com.smartrecruit.application.model;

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

/** Message between the candidate and the company about an application (BE-MSG-01). */
@Entity
@Table(name = "application_messages", indexes = @Index(name = "idx_application_messages_application", columnList = "applicationId"))
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class ApplicationMessage {

    @Id
    private UUID id;

    private UUID applicationId;

    private UUID senderId;

    /** False when a member of the company wrote it. */
    private boolean fromCandidate;

    @Column(length = 2000)
    private String content;

    private Instant sentAt;
}
