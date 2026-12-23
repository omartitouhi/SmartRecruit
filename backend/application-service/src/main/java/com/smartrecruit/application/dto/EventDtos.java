package com.smartrecruit.application.dto;

import com.smartrecruit.application.model.RecruitmentEvent;
import com.smartrecruit.application.security.RawText;
import jakarta.validation.constraints.Future;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

/** Bodies of the recruiting events (BE-EVT-01). */
public final class EventDtos {

    private EventDtos() {
    }

    /** A place or a link is required, checked by the service. */
    public record EventRequest(
            @NotBlank(message = "Le titre est obligatoire") @Size(max = 150) String title,
            @Size(max = 3000) String description,
            @NotNull(message = "La date est obligatoire") @Future(message = "La date doit être dans le futur") Instant startsAt,
            @Size(max = 255) String location,
            @Size(max = 500) @Pattern(regexp = "^$|^https://[^\\s/<>\"'][^\\s<>\"']*$", message = "Le lien doit commencer par https://") @RawText String onlineUrl,
            @Min(value = 1, message = "Au moins une place") @Max(value = 5000, message = "5000 places au plus") int capacity,
            @Size(max = 20, message = "20 offres au plus") List<@NotNull UUID> jobIds) {
    }

    public enum Place { REGISTERED, WAITING }

    /** {@code myPlace}: null for a recruiter or a candidate who is not registered; the online link is only told to those who have a seat. */
    public record EventResponse(UUID id, UUID companyId, String companyName, String title, String description, Instant startsAt,
                                String location, boolean online, String onlineUrl, int capacity, List<UUID> jobIds,
                                boolean cancelled, int registered, int waiting, Place myPlace) {

        public static EventResponse of(RecruitmentEvent e, int registrations, Place myPlace, boolean showLink) {
            return new EventResponse(e.getId(), e.getCompanyId(), e.getCompanyName(), e.getTitle(), e.getDescription(), e.getStartsAt(),
                    e.getLocation(), e.getOnlineUrl() != null, showLink ? e.getOnlineUrl() : null, e.getCapacity(),
                    e.getJobIds() == null ? List.of() : e.getJobIds(), e.getCancelledAt() != null,
                    Math.min(registrations, e.getCapacity()), Math.max(0, registrations - e.getCapacity()), myPlace);
        }
    }

    /**
     * {@code candidateName}: null when the account no longer exists. {@code anonymous} (BE-APP-09): neither name nor id,
     * the id would lead to the application.
     */
    public record Registration(UUID candidateId, String candidateName, boolean anonymous, Instant registeredAt, Place place) {
    }
}
