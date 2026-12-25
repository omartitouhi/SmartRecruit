package com.smartrecruit.application.offer;

import java.time.Instant;
import java.time.LocalDate;
import java.util.UUID;

/**
 * Step of an offer letter (BE-OFFER-02), kept as JSON.
 *
 * @param revision  revision of the letter at that moment
 * @param salary    wished by the candidate, only when they negotiate
 * @param startDate same
 */
public record OfferEvent(Type type, Instant at, UUID actorId, int revision, String message, Integer salary, LocalDate startDate) {

    public enum Type {
        SUBMITTED(true), APPROVED(true), RETURNED(true), SENT(false), NEGOTIATED(false), MAINTAINED(false), ACCEPTED(false),
        DECLINED(false), SIGNED(false), WITHDRAWN(false);

        /** Between the members of the company only. */
        final boolean internal;

        Type(boolean internal) {
            this.internal = internal;
        }
    }
}
