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
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

/**
 * Offer made to an accepted candidate (BE-OFFER-01). The company works on {@code terms} and {@code content}; the candidate
 * only ever sees, accepts and signs {@code sent}, a copy frozen when the letter left.
 */
@Entity
@Table(name = "offer_letters", indexes = {@Index(name = "ix_offer_letters_company", columnList = "companyId"),
        @Index(name = "ix_offer_letters_candidate", columnList = "candidateId")})
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class OfferLetter {

    public enum Status {
        DRAFT,
        /** Written by a member, waits for an owner of the company. */
        PENDING_APPROVAL,
        SENT, NEGOTIATING,
        /** Agreed, not signed yet. */
        ACCEPTED,
        SIGNED, DECLINED, WITHDRAWN;

        public boolean over() {
            return this == DECLINED || this == WITHDRAWN;
        }
    }

    /**
     * @param text      the letter with every field filled in
     * @param signatory name of the recruiter who sent or approved it
     */
    public record Sent(int revision, OfferTerms terms, String text, Instant at, UUID by, String signatory, String companyName,
                       String candidateName) {
    }

    @Id
    private UUID id;

    /** Two people deciding at the same moment: the second one gets a 409. */
    @Version
    private long lockVersion;

    @Column(nullable = false)
    private UUID applicationId;

    @Column(nullable = false)
    private UUID jobId;

    @Column(nullable = false)
    private UUID companyId;

    @Column(nullable = false)
    private UUID candidateId;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 20)
    private Status status;

    /** Grows with each change of the letter: nobody approves, accepts or signs another text than the one they read. */
    @Column(nullable = false)
    private int revision;

    @JdbcTypeCode(SqlTypes.JSON)
    @Column(nullable = false)
    private OfferTerms terms;

    /** With its {@code {fields}}, see {@link OfferText}. */
    @Column(nullable = false, length = 20000)
    private String content;

    /** Null until the letter is sent. */
    @JdbcTypeCode(SqlTypes.JSON)
    private Sent sent;

    @JdbcTypeCode(SqlTypes.JSON)
    @Column(nullable = false)
    private List<OfferEvent> history;

    @Column(nullable = false)
    private UUID createdBy;

    @Column(nullable = false)
    private Instant createdAt;

    @Column(nullable = false)
    private Instant updatedAt;

    private Instant signedAt;

    @Column(length = 150)
    private String signerName;

    /** SHA-256 of the signed PDF. */
    @Column(length = 64)
    private String documentHash;

    /** The last day to accept has passed without an agreement. */
    public boolean expired(LocalDate today) {
        return (status == Status.SENT || status == Status.NEGOTIATING) && today.isAfter(sent.terms().answerBy());
    }

    void moveTo(Status next, OfferEvent.Type type, Instant at, UUID actorId, String message) {
        moveTo(next, new OfferEvent(type, at, actorId, revision, message, null, null));
    }

    void moveTo(Status next, OfferEvent event) {
        status = next;
        List<OfferEvent> events = new ArrayList<>(history);
        events.add(event);
        history = events;
        updatedAt = event.at();
    }
}
