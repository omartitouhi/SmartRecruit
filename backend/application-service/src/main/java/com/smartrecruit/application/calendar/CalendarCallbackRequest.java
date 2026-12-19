package com.smartrecruit.application.calendar;

import com.smartrecruit.application.security.RawText;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

/** Code and state the provider appended to the redirect URI, handed back by the SPA (BE-INT-04). */
public record CalendarCallbackRequest(@NotBlank @Size(max = 4096) @RawText String code,
                                      @NotBlank @Size(max = 64) @RawText String state) {
}
