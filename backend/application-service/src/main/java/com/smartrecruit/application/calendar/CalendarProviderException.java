package com.smartrecruit.application.calendar;

/** Any other failure of a provider call (unreachable, 5xx, unexpected answer): retried at the next change. */
public class CalendarProviderException extends RuntimeException {

    public CalendarProviderException(String message, Throwable cause) {
        super(message, cause);
    }
}
