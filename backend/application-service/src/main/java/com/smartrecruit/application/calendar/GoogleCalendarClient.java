package com.smartrecruit.application.calendar;

import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;
import org.springframework.web.util.UriComponentsBuilder;

import java.time.Clock;
import java.util.LinkedHashMap;
import java.util.Map;

/** Google Calendar API v3, events of the {@code primary} calendar (BE-INT-04). */
@Component
public class GoogleCalendarClient extends CalendarApiClient {

    public GoogleCalendarClient(Clock clock) {
        super(clock);
    }

    @Override
    public CalendarProvider provider() {
        return CalendarProvider.GOOGLE;
    }

    @Override
    protected String scopes() {
        return "openid email https://www.googleapis.com/auth/calendar.events";
    }

    /** offline + consent: Google only returns a refresh token on these terms. */
    @Override
    protected void customizeAuthorization(UriComponentsBuilder builder) {
        builder.queryParam("access_type", "offline").queryParam("prompt", "consent");
    }

    @Override
    protected String eventsUri(CalendarProperties.Provider config) {
        return config.apiBaseUri() + "/calendars/primary/events";
    }

    @Override
    protected RestClient.RequestBodySpec updateRequest(CalendarProperties.Provider config, String eventId) {
        return http.put().uri(eventsUri(config) + "/{id}", eventId);
    }

    @Override
    protected Map<String, Object> eventBody(EventDetails event) {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("summary", event.title());
        body.put("description", event.description());
        if (event.location() != null) {
            body.put("location", event.location());
        }
        body.put("start", Map.of("dateTime", event.start().toString(), "timeZone", "UTC"));
        body.put("end", Map.of("dateTime", event.end().toString(), "timeZone", "UTC"));
        return body;
    }
}
