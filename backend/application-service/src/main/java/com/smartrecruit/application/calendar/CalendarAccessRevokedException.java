package com.smartrecruit.application.calendar;

/** The provider refused the token or the refresh token (revoked, expired, permission withdrawn): reconnect needed. */
public class CalendarAccessRevokedException extends RuntimeException {

    public CalendarAccessRevokedException(String message) {
        super(message);
    }
}
