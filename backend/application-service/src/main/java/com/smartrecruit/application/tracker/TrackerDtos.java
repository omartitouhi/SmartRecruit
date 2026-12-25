package com.smartrecruit.application.tracker;

import com.smartrecruit.application.security.RawText;
import com.smartrecruit.application.tracker.TrackedApplication.ContractType;
import com.smartrecruit.application.tracker.TrackedApplication.Event;
import com.smartrecruit.application.tracker.TrackedApplication.EventType;
import com.smartrecruit.application.tracker.TrackedApplication.Note;
import com.smartrecruit.application.tracker.TrackedApplication.Status;
import com.smartrecruit.application.tracker.TrackedApplication.StatusChange;
import com.smartrecruit.application.tracker.TrackedApplication.WorkMode;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

/** Bodies of the application tracker of candidates (BE-TRACK-01 to 03). */
public final class TrackerDtos {

    private TrackerDtos() {
    }

    /** The offer itself. {@code status} only counts at creation, {@code TO_APPLY} by default. */
    public record TrackedRequest(
            @NotBlank @Size(max = 200) String title,
            @Size(max = 200) String company,
            @Size(max = 200) String location,
            ContractType contractType,
            WorkMode workMode,
            @Size(max = 120) String salary,
            @Size(max = 80) String source,
            // Shown as a link: never javascript: or data:.
            @RawText @Size(max = 2000) @Pattern(regexp = "https?://[^\\s<>\"]+", flags = Pattern.Flag.CASE_INSENSITIVE,
                    message = "doit être une adresse web (http ou https)") String url,
            @Size(max = 20_000) String description,
            @Size(max = 50) List<@NotBlank @Size(max = 80) String> skills,
            LocalDate deadline,
            LocalDate appliedOn,
            Status status) {
    }

    public record StatusRequest(@NotNull Status status) {
    }

    public record NoteRequest(@NotBlank @Size(max = 5000) String text) {
    }

    public record EventRequest(
            @NotNull EventType type,
            @NotBlank @Size(max = 200) String title,
            @NotNull Instant startsAt,
            @NotNull @Min(5) @Max(1440) Integer durationMinutes,
            @Size(max = 500) String location,
            @Min(0) @Max(10_080) Integer remindBefore) {
    }

    /** Empty: the letter is erased. */
    public record LetterRequest(@Size(max = 5000) String text) {
    }

    /** Line of the list, the board and the calendar: without the text of the offer nor of the notes. */
    public record TrackedSummary(UUID id, String title, String company, String location, ContractType contractType, WorkMode workMode,
                                 String salary, String source, String url, LocalDate deadline, Status status, LocalDate appliedOn,
                                 int notesCount, List<Event> events, List<StatusChange> statusHistory, Instant createdAt, Instant updatedAt) {

        static TrackedSummary of(TrackedApplication t) {
            return new TrackedSummary(t.getId(), t.getTitle(), t.getCompany(), t.getLocation(), t.getContractType(), t.getWorkMode(),
                    t.getSalary(), t.getSource(), t.getUrl(), t.getDeadline(), t.getStatus(), t.getAppliedOn(),
                    t.getNotes().size(), t.getEvents(), t.getStatusHistory(), t.getCreatedAt(), t.getUpdatedAt());
        }
    }

    public record TrackedResponse(UUID id, String title, String company, String location, ContractType contractType, WorkMode workMode,
                                  String salary, String source, String url, String description, List<String> skills, LocalDate deadline,
                                  Status status, LocalDate appliedOn, List<StatusChange> statusHistory, List<Note> notes,
                                  List<Event> events, String coverLetter, Instant createdAt, Instant updatedAt) {

        static TrackedResponse of(TrackedApplication t) {
            return new TrackedResponse(t.getId(), t.getTitle(), t.getCompany(), t.getLocation(), t.getContractType(), t.getWorkMode(),
                    t.getSalary(), t.getSource(), t.getUrl(), t.getDescription(), t.getSkills(), t.getDeadline(),
                    t.getStatus(), t.getAppliedOn(), t.getStatusHistory(), t.getNotes(), t.getEvents(),
                    t.getCoverLetter(), t.getCreatedAt(), t.getUpdatedAt());
        }
    }
}
