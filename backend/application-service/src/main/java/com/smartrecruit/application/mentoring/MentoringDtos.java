package com.smartrecruit.application.mentoring;

import com.smartrecruit.application.mentoring.MentoringSession.Kind;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

/** Bodies of the mentoring (BE-MENT-01 to 03). */
public final class MentoringDtos {

    private MentoringDtos() {
    }

    public record ProfileRequest(
            @NotBlank(message = "Présentez-vous en une ligne") @Size(max = 120) String headline,
            @NotBlank(message = "La présentation est obligatoire") @Size(max = 2000) String bio,
            @NotNull @Size(max = 8, message = "8 sujets au plus") List<@NotBlank @Size(max = 40) String> topics,
            boolean active) {
    }

    /** {@code rating}: null as long as nobody rated a session. */
    public record ProfileResponse(String name, String company, String headline, String bio, List<String> topics, boolean active,
                                  Double rating, long sessions) {
    }

    public record SlotsRequest(@NotEmpty(message = "Choisissez au moins un créneau") @Size(max = 20, message = "20 créneaux à la fois au plus")
                               List<@NotNull Instant> startsAt,
                               @Min(value = 15, message = "15 minutes au moins") @Max(value = 120, message = "2 heures au plus") int durationMinutes) {
    }

    public record Slot(UUID id, Instant startsAt, int durationMinutes) {
    }

    public record Mentor(UUID id, String name, UUID companyId, String company, String headline, String bio, List<String> topics,
                         Double rating, long sessions, List<Slot> slots) {
    }

    public record BookingRequest(@NotNull(message = "Choisissez conseil ou entretien blanc") Kind kind,
                                 @NotBlank(message = "Dites au mentor ce que vous attendez") @Size(max = 1000) String goal) {
    }

    /** Session of the candidate. */
    public record Booking(UUID id, Instant startsAt, int durationMinutes, Instant closesAt, Kind kind, String goal, String mentorName,
                          String company, boolean cancelled, String feedback, Integer rating, String ratingComment) {
    }

    /** Session of the mentor: a free slot has no {@code kind}. {@code candidateName}: null when the name could not be read. */
    public record MentorSession(UUID id, Instant startsAt, int durationMinutes, Instant closesAt, Kind kind, String goal,
                                String candidateName, boolean cancelled, String feedback, Integer rating, String ratingComment) {
    }

    public record FeedbackRequest(@NotBlank(message = "Écrivez vos conseils") @Size(max = 3000) String feedback) {
    }

    public record RatingRequest(@Min(1) @Max(5) int rating, @Size(max = 1000) String comment) {
    }

    public record MentoringRoom(UUID id, Kind kind, String otherName, Instant scheduledAt, int durationMinutes, Instant opensAt,
                                Instant closesAt, boolean open) {
    }
}
