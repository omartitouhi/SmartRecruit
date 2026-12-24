package com.smartrecruit.user.dto;

import com.fasterxml.jackson.annotation.JsonIgnore;
import com.smartrecruit.user.model.RecruiterSettings;
import com.smartrecruit.user.model.RecruiterSettings.WeeklySlot;
import jakarta.validation.Valid;
import jakarta.validation.constraints.AssertTrue;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

import java.time.DateTimeException;
import java.time.ZoneId;
import java.util.List;
import java.util.Set;
import java.util.UUID;

/**
 * Body and answer of {@code /api/v1/users/recruiters/me/settings} (BE-COMP-09, BE-COMP-10). A PUT replaces
 * everything; what is absent takes its default value.
 */
public record RecruiterSettingsDto(
        @Size(max = 500, message = "La signature ne doit pas dépasser 500 caractères")
        String signature,

        @Size(max = 21, message = "21 plages horaires au plus")
        List<@NotNull(message = "Une plage horaire ne peut pas être vide") @Valid Slot> availability,

        Set<@NotNull(message = "Notification inconnue") @Pattern(regexp = EVENTS, message = "Notification inconnue") String> mutedInApp,

        Set<@NotNull(message = "Notification inconnue") @Pattern(regexp = EVENTS, message = "Notification inconnue") String> mutedEmail,

        @Pattern(regexp = "^(fr|en)$", message = "La langue doit être fr ou en")
        String language,

        @Size(max = 60, message = "Fuseau horaire inconnu")
        String timeZone) {

    /** Notifications a recruiter can receive; the types are those of application-service and job-service. */
    static final String EVENTS = "^(APPLICATION_RECEIVED|INTERVIEW_CONFIRMED|JOB_EXPIRING|JOB_APPROVAL|MESSAGE_RECEIVED)$";
    public static final String DEFAULT_ZONE = "Europe/Paris";
    private static final String TIME = "^([01]\\d|2[0-3]):[0-5]\\d$";

    public record Slot(
            @Min(value = 1, message = "Le jour va de 1 (lundi) à 7") @Max(value = 7, message = "Le jour va de 1 (lundi) à 7") int day,
            @NotNull(message = "L'heure de début est obligatoire") @Pattern(regexp = TIME, message = "Heure attendue au format HH:mm") String start,
            @NotNull(message = "L'heure de fin est obligatoire") @Pattern(regexp = TIME, message = "Heure attendue au format HH:mm") String end) {

        /** HH:mm sorts like the time it stands for. */
        @JsonIgnore
        @AssertTrue(message = "L'heure de fin doit suivre l'heure de début")
        public boolean isOrdered() {
            return start == null || end == null || start.compareTo(end) < 0;
        }
    }

    public RecruiterSettingsDto {
        signature = signature == null || signature.isBlank() ? null : signature.strip();
        availability = availability == null ? List.of() : availability;
        mutedInApp = mutedInApp == null ? Set.of() : mutedInApp;
        mutedEmail = mutedEmail == null ? Set.of() : mutedEmail;
        language = language == null ? "fr" : language;
        timeZone = timeZone == null || timeZone.isBlank() ? DEFAULT_ZONE : timeZone.strip();
    }

    @JsonIgnore
    @AssertTrue(message = "Fuseau horaire inconnu")
    public boolean isKnownTimeZone() {
        try {
            ZoneId.of(timeZone);
            return true;
        } catch (DateTimeException e) {
            return false;
        }
    }

    /** @param settings null for a recruiter who never saved any: the defaults */
    public static RecruiterSettingsDto from(RecruiterSettings settings) {
        if (settings == null) {
            return new RecruiterSettingsDto(null, null, null, null, null, null);
        }
        return new RecruiterSettingsDto(settings.getSignature(),
                settings.getAvailability() == null ? null : settings.getAvailability().stream()
                        .map(slot -> new Slot(slot.day(), slot.start(), slot.end())).toList(),
                settings.getMutedInApp() == null ? null : Set.copyOf(settings.getMutedInApp()),
                settings.getMutedEmail() == null ? null : Set.copyOf(settings.getMutedEmail()),
                settings.getLanguage(), settings.getTimeZone());
    }

    public RecruiterSettings toModel(UUID accountId) {
        return new RecruiterSettings(accountId, signature,
                availability.stream().map(slot -> new WeeklySlot(slot.day(), slot.start(), slot.end())).toList(),
                List.copyOf(mutedInApp), List.copyOf(mutedEmail), language, timeZone);
    }
}
