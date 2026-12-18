package com.smartrecruit.application.calendar;

import java.time.Instant;

/**
 * State of one provider for the recruiter (BE-INT-04). {@code configured=false} means the server has no OAuth
 * client for it ({@code status=UNAVAILABLE}); tokens are never exposed.
 */
public record CalendarConnectionResponse(String provider, String label, boolean configured,
                                         CalendarConnectionStatus status, String accountEmail, Instant connectedAt) {
}
