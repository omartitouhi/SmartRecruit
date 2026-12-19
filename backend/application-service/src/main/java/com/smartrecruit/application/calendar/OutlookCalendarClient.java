package com.smartrecruit.application.calendar;

import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;
import org.springframework.web.util.UriComponentsBuilder;

import java.time.Clock;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.util.LinkedHashMap;
import java.util.Map;

/** Microsoft Graph v1.0, events of the signed-in user's default calendar (BE-INT-04). */
@Component
public class OutlookCalendarClient extends CalendarApiClient {

    /** Graph's dateTimeTimeZone: local time without offset, the zone given apart. */
    private static final DateTimeFormatter GRAPH_DATE_TIME = DateTimeFormatter.ofPattern("yyyy-MM-dd'T'HH:mm:ss")
            .withZone(ZoneOffset.UTC);

    public OutlookCalendarClient(Clock clock) {
        super(clock);
    }

    @Override
    public CalendarProvider provider() {
        return CalendarProvider.OUTLOOK;
    }

    /** offline_access: Microsoft only returns a refresh token with this scope. */
    @Override
    protected String scopes() {
        return "openid email offline_access https://graph.microsoft.com/Calendars.ReadWrite";
    }

    @Override
    protected void customizeAuthorization(UriComponentsBuilder builder) {
        builder.queryParam("response_mode", "query").queryParam("prompt", "select_account");
    }

    @Override
    protected String eventsUri(CalendarProperties.Provider config) {
        return config.apiBaseUri() + "/me/events";
    }

    @Override
    protected RestClient.RequestBodySpec updateRequest(CalendarProperties.Provider config, String eventId) {
        return http.patch().uri(eventsUri(config) + "/{id}", eventId);
    }

    @Override
    protected Map<String, Object> eventBody(EventDetails event) {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("subject", event.title());
        body.put("body", Map.of("contentType", "text", "content", event.description()));
        body.put("start", Map.of("dateTime", GRAPH_DATE_TIME.format(event.start()), "timeZone", "UTC"));
        body.put("end", Map.of("dateTime", GRAPH_DATE_TIME.format(event.end()), "timeZone", "UTC"));
        body.put("location", Map.of("displayName", event.location() == null ? "" : event.location()));
        return body;
    }
}
