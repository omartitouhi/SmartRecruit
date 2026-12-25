package com.smartrecruit.application.offer;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Id;
import jakarta.persistence.Index;
import jakarta.persistence.Table;
import jakarta.persistence.Version;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.time.Instant;
import java.time.LocalDate;
import java.util.UUID;

/** Document to provide or task to do before or after the first day (BE-OFFER-04). */
@Entity
@Table(name = "onboarding_items", indexes = @Index(name = "ix_onboarding_items_onboarding", columnList = "onboardingId"))
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class OnboardingItem {

    public enum Kind {DOCUMENT, TASK}

    public enum Status {
        TODO,
        /** Document received, not checked yet. */
        SUBMITTED,
        DONE
    }

    @Id
    private UUID id;

    @Version
    private long lockVersion;

    @Column(nullable = false)
    private UUID onboardingId;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 10)
    private Kind kind;

    @Column(nullable = false, length = 150)
    private String title;

    @Column(length = 1000)
    private String description;

    /** Null when it is up to the candidate. */
    private UUID assigneeId;

    @Column(nullable = false)
    private LocalDate dueOn;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 10)
    private Status status;

    /** Why a document has to be sent again. */
    @Column(length = 500)
    private String comment;

    @Column(length = 200)
    private String fileName;

    private Integer fileSize;

    private Instant completedAt;

    private UUID completedBy;
}
