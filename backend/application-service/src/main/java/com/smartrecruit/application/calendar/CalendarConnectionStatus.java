package com.smartrecruit.application.calendar;

/**
 * State of a recruiter's calendar for one provider (BE-INT-04). Only CONNECTED and NEEDS_RECONNECT are stored;
 * DISCONNECTED (no stored connection) and UNAVAILABLE (provider not configured on the server) are computed.
 */
public enum CalendarConnectionStatus {
    CONNECTED,
    NEEDS_RECONNECT,
    DISCONNECTED,
    UNAVAILABLE
}
