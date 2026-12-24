package com.smartrecruit.application.model;

import java.time.Instant;

/** Interview of an earlier round (BE-PIPE-03), kept when the application moves to the next interview stage. */
public record PastInterview(int round, String stageName, Instant scheduledAt, Integer durationMinutes, InterviewMode mode,
                            InterviewType type) {
}
