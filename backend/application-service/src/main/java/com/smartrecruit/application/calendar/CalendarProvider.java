package com.smartrecruit.application.calendar;

import com.smartrecruit.application.exception.ApiException;
import org.springframework.http.HttpStatus;

import java.util.Arrays;

/** External calendars a recruiter can connect (BE-INT-04); {@link #slug()} is the value used in the URLs. */
public enum CalendarProvider {
    GOOGLE("google", "Google Agenda"),
    OUTLOOK("outlook", "Outlook");

    private final String slug;
    private final String label;

    CalendarProvider(String slug, String label) {
        this.slug = slug;
        this.label = label;
    }

    public String slug() {
        return slug;
    }

    public String label() {
        return label;
    }

    /** @throws ApiException 404 for an unknown provider */
    public static CalendarProvider fromSlug(String slug) {
        return Arrays.stream(values()).filter(provider -> provider.slug.equalsIgnoreCase(slug)).findFirst()
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "Agenda inconnu : " + slug));
    }
}
