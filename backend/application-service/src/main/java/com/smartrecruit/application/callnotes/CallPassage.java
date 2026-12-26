package com.smartrecruit.application.callnotes;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Index;
import jakarta.persistence.Table;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;

import java.time.Instant;
import java.util.UUID;

/** What one person said without a pause (BE-NOTES-02). Each browser sends its own microphone, so the speaker is always known. */
@Entity
@Table(name = "call_passages", indexes = @Index(name = "ix_call_passages_notes", columnList = "notesId, saidAt"))
@Getter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class CallPassage {

    static final int TEXT_MAX = 3000;

    /** Chosen by the browser: sent twice after a lost connection, a passage is stored once. */
    @Id
    private UUID id;

    @Column(nullable = false)
    private UUID notesId;

    /** The candidate, or else someone of the company. */
    @Column(nullable = false)
    private boolean candidate;

    @Column(nullable = false, length = TEXT_MAX)
    private String text;

    @Column(nullable = false)
    private Instant saidAt;
}
