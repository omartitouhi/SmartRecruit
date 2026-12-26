package com.smartrecruit.dashboard.control;

import com.smartrecruit.dashboard.control.Announcement.Audience;
import com.smartrecruit.dashboard.control.Announcement.Tone;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import java.time.Instant;
import java.util.UUID;

/** Bodies of the control centre (BE-CTRL-01, 02). */
public final class ControlDtos {

    private ControlDtos() {
    }

    /** {@code enabled} null: never changed on screen, the configuration of the gateway applies. */
    public record FeatureState(Feature key, Boolean enabled, Instant updatedAt) {
    }

    public record SwitchRequest(@NotNull(message = "L'état est obligatoire") Boolean enabled) {
    }

    /** {@code startsAt} null: at once. */
    public record AnnouncementRequest(@NotBlank(message = "Le message est obligatoire") @Size(max = 300, message = "300 caractères au plus") String message,
                                      @NotNull(message = "Le ton est obligatoire") Tone tone,
                                      @NotNull(message = "Le public est obligatoire") Audience audience,
                                      Instant startsAt, Instant endsAt) {
    }

    /** What everybody reads. */
    public record PublicAnnouncement(UUID id, String message, Tone tone) {
    }
}
