package com.smartrecruit.application.client;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.smartrecruit.application.exception.ApiException;
import com.smartrecruit.application.security.InternalIdentityVerifier;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;

import java.time.Clock;
import java.time.DateTimeException;
import java.time.Duration;
import java.time.ZoneId;
import java.util.List;
import java.util.Set;
import java.util.UUID;

/** {@code GET /internal/v1/recruiters/{id}/settings} of user-service (BE-COMP-09, BE-COMP-10). */
@Component
public class RecruiterSettingsClient {

    private static final ZoneId DEFAULT_ZONE = ZoneId.of("Europe/Paris");

    public record WeeklySlot(int day, String start, String end) {
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record RecruiterSettings(String signature, List<WeeklySlot> availability, Set<String> mutedInApp,
                                    Set<String> mutedEmail, String timeZone) {

        static final RecruiterSettings DEFAULTS = new RecruiterSettings(null, List.of(), Set.of(), Set.of(), null);

        public boolean inApp(String type) {
            return mutedInApp == null || !mutedInApp.contains(type);
        }

        public boolean email(String type) {
            return mutedEmail == null || !mutedEmail.contains(type);
        }

        public ZoneId zone() {
            try {
                return timeZone == null ? DEFAULT_ZONE : ZoneId.of(timeZone);
            } catch (DateTimeException e) {
                return DEFAULT_ZONE;
            }
        }
    }

    private final RestClient client;

    public RecruiterSettingsClient(ServiceEndpointsProperties endpoints, InternalIdentityVerifier signer, Clock clock) {
        this.client = ServiceRestClients.create(endpoints.userServiceUri(), signer, clock, Duration.ofSeconds(5));
    }

    /** The defaults (every notification on) when user-service does not answer: better one too many than none. */
    public RecruiterSettings of(UUID recruiterId) {
        try {
            return ServiceRestClients.find(client, RecruiterSettings.class, "user-service",
                    "/internal/v1/recruiters/{id}/settings", recruiterId).orElse(RecruiterSettings.DEFAULTS);
        } catch (ApiException e) {
            return RecruiterSettings.DEFAULTS;
        }
    }
}
