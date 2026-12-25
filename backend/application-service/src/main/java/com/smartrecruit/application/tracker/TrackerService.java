package com.smartrecruit.application.tracker;

import com.smartrecruit.application.exception.ApiException;
import com.smartrecruit.application.tracker.TrackedApplication.Event;
import com.smartrecruit.application.tracker.TrackedApplication.Note;
import com.smartrecruit.application.tracker.TrackedApplication.Status;
import com.smartrecruit.application.tracker.TrackedApplication.StatusChange;
import com.smartrecruit.application.tracker.TrackerDtos.EventRequest;
import com.smartrecruit.application.tracker.TrackerDtos.TrackedRequest;
import com.smartrecruit.application.tracker.TrackerDtos.TrackedResponse;
import com.smartrecruit.application.tracker.TrackerDtos.TrackedSummary;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.UUID;
import java.util.function.Consumer;
import java.util.function.Predicate;

/** Applications made on other sites, kept by the candidate for themselves (BE-TRACK-01 to 03). */
@Service
@RequiredArgsConstructor
public class TrackerService {

    static final int MAX_TRACKED = 500;
    static final int MAX_NOTES = 100;
    static final int MAX_EVENTS = 50;

    private final TrackedApplicationRepository tracked;
    private final Clock clock;

    @Transactional(readOnly = true)
    public List<TrackedSummary> list(UUID candidateId) {
        return tracked.findByCandidateIdOrderByCreatedAtDesc(candidateId).stream().map(TrackedSummary::of).toList();
    }

    /** Everything the candidate keeps here, for their export (BE-USER-05). */
    @Transactional(readOnly = true)
    public List<TrackedResponse> export(UUID candidateId) {
        return tracked.findByCandidateIdOrderByCreatedAtDesc(candidateId).stream().map(TrackedResponse::of).toList();
    }

    @Transactional(readOnly = true)
    public TrackedResponse get(UUID candidateId, UUID id) {
        return TrackedResponse.of(find(candidateId, id));
    }

    @Transactional
    public TrackedResponse create(UUID candidateId, TrackedRequest request) {
        if (tracked.countByCandidateId(candidateId) >= MAX_TRACKED) {
            throw new ApiException(HttpStatus.CONFLICT, "Vous suivez déjà " + MAX_TRACKED + " offres : supprimez-en une pour en ajouter.");
        }
        Status status = request.status() == null ? Status.TO_APPLY : request.status();
        Instant now = clock.instant();
        TrackedApplication application = TrackedApplication.builder().id(UUID.randomUUID()).candidateId(candidateId).status(status)
                .statusHistory(List.of(new StatusChange(status, now))).notes(List.of()).events(List.of()).createdAt(now).build();
        fill(application, request);
        dateTheApplication(application);
        return save(application);
    }

    @Transactional
    public TrackedResponse update(UUID candidateId, UUID id, TrackedRequest request) {
        return change(candidateId, id, application -> fill(application, request));
    }

    @Transactional
    public TrackedResponse move(UUID candidateId, UUID id, Status status) {
        return change(candidateId, id, application -> {
            if (application.getStatus() == status) {
                return;
            }
            application.setStatus(status);
            application.setStatusHistory(with(application.getStatusHistory(), new StatusChange(status, clock.instant())));
            dateTheApplication(application);
        });
    }

    @Transactional
    public TrackedResponse keepLetter(UUID candidateId, UUID id, String letter) {
        return change(candidateId, id, application -> application.setCoverLetter(text(letter)));
    }

    @Transactional
    public void delete(UUID candidateId, UUID id) {
        tracked.delete(find(candidateId, id));
    }

    @Transactional
    public TrackedResponse addNote(UUID candidateId, UUID id, String text) {
        return change(candidateId, id, application -> {
            requireRoom(application.getNotes(), MAX_NOTES, "notes");
            Instant now = clock.instant();
            application.setNotes(with(application.getNotes(), new Note(UUID.randomUUID(), text.strip(), now, now)));
        });
    }

    @Transactional
    public TrackedResponse editNote(UUID candidateId, UUID id, UUID noteId, String text) {
        return change(candidateId, id, application -> {
            requireOne(application.getNotes(), note -> note.id().equals(noteId), "Note introuvable");
            application.setNotes(application.getNotes().stream().map(note -> note.id().equals(noteId)
                    ? new Note(noteId, text.strip(), note.createdAt(), clock.instant()) : note).toList());
        });
    }

    @Transactional
    public TrackedResponse deleteNote(UUID candidateId, UUID id, UUID noteId) {
        return change(candidateId, id, application ->
                application.setNotes(application.getNotes().stream().filter(note -> !note.id().equals(noteId)).toList()));
    }

    @Transactional
    public TrackedResponse addEvent(UUID candidateId, UUID id, EventRequest request) {
        return change(candidateId, id, application -> {
            requireRoom(application.getEvents(), MAX_EVENTS, "dates");
            application.setEvents(sorted(with(application.getEvents(), event(UUID.randomUUID(), request))));
        });
    }

    @Transactional
    public TrackedResponse editEvent(UUID candidateId, UUID id, UUID eventId, EventRequest request) {
        return change(candidateId, id, application -> {
            requireOne(application.getEvents(), event -> event.id().equals(eventId), "Date introuvable");
            application.setEvents(sorted(application.getEvents().stream()
                    .map(event -> event.id().equals(eventId) ? event(eventId, request) : event).toList()));
        });
    }

    @Transactional
    public TrackedResponse deleteEvent(UUID candidateId, UUID id, UUID eventId) {
        return change(candidateId, id, application ->
                application.setEvents(application.getEvents().stream().filter(event -> !event.id().equals(eventId)).toList()));
    }

    /** 404 for the application of someone else too: nobody learns that it exists. */
    private TrackedApplication find(UUID candidateId, UUID id) {
        return tracked.findByIdAndCandidateId(id, candidateId)
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "Cette candidature suivie n'existe pas ou a été supprimée."));
    }

    private TrackedResponse change(UUID candidateId, UUID id, Consumer<TrackedApplication> change) {
        TrackedApplication application = find(candidateId, id);
        change.accept(application);
        return save(application);
    }

    private TrackedResponse save(TrackedApplication application) {
        application.setUpdatedAt(clock.instant());
        application.setNextReminderAt(TrackerReminders.next(application, clock.instant()));
        return TrackedResponse.of(tracked.save(application));
    }

    private static void fill(TrackedApplication application, TrackedRequest request) {
        application.setTitle(request.title().strip());
        application.setCompany(text(request.company()));
        application.setLocation(text(request.location()));
        application.setContractType(request.contractType());
        application.setWorkMode(request.workMode());
        application.setSalary(text(request.salary()));
        application.setSource(text(request.source()));
        application.setUrl(request.url());
        application.setDescription(text(request.description()));
        application.setSkills(request.skills() == null ? List.of() : request.skills().stream().map(String::strip).distinct().toList());
        application.setDeadline(request.deadline());
        application.setAppliedOn(request.appliedOn());
    }

    /** An application already sent has a date: today, until the candidate corrects it. */
    private void dateTheApplication(TrackedApplication application) {
        Status status = application.getStatus();
        if (application.getAppliedOn() == null && status != Status.TO_APPLY && status != Status.WITHDRAWN) {
            application.setAppliedOn(LocalDate.now(clock));
        }
    }

    private static Event event(UUID id, EventRequest request) {
        return new Event(id, request.type(), request.title().strip(), request.startsAt(), request.durationMinutes(), text(request.location()),
                request.remindBefore());
    }

    private static List<Event> sorted(List<Event> events) {
        return events.stream().sorted(Comparator.comparing(Event::startsAt)).toList();
    }

    private static String text(String value) {
        return value == null || value.isBlank() ? null : value.strip();
    }

    private static <T> List<T> with(List<T> items, T added) {
        List<T> all = new ArrayList<>(items);
        all.add(added);
        return all;
    }

    private static void requireRoom(List<?> items, int max, String what) {
        if (items.size() >= max) {
            throw new ApiException(HttpStatus.CONFLICT, "Pas plus de " + max + " " + what + " par offre.");
        }
    }

    private static <T> void requireOne(List<T> items, Predicate<T> wanted, String message) {
        if (items.stream().noneMatch(wanted)) {
            throw new ApiException(HttpStatus.NOT_FOUND, message);
        }
    }
}
