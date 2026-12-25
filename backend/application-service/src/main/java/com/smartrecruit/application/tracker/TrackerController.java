package com.smartrecruit.application.tracker;

import com.smartrecruit.application.security.AuthenticatedUser;
import com.smartrecruit.application.tracker.TrackerDtos.EventRequest;
import com.smartrecruit.application.tracker.TrackerDtos.LetterRequest;
import com.smartrecruit.application.tracker.TrackerDtos.NoteRequest;
import com.smartrecruit.application.tracker.TrackerDtos.StatusRequest;
import com.smartrecruit.application.tracker.TrackerDtos.TrackedRequest;
import com.smartrecruit.application.tracker.TrackerDtos.TrackedResponse;
import com.smartrecruit.application.tracker.TrackerDtos.TrackedSummary;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.UUID;

/** Applications the candidate made on other sites (BE-TRACK-01), their notes (02) and their dates (03). */
@RestController
@RequestMapping("/api/v1/applications/tracked")
@PreAuthorize("hasRole('CANDIDATE')")
@RequiredArgsConstructor
public class TrackerController {

    private final TrackerService tracker;

    @GetMapping
    public List<TrackedSummary> list(@AuthenticationPrincipal AuthenticatedUser user) {
        return tracker.list(user.id());
    }

    @GetMapping("/{id}")
    public TrackedResponse get(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id) {
        return tracker.get(user.id(), id);
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public TrackedResponse create(@AuthenticationPrincipal AuthenticatedUser user, @Valid @RequestBody TrackedRequest request) {
        return tracker.create(user.id(), request);
    }

    @PutMapping("/{id}")
    public TrackedResponse update(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id,
                                  @Valid @RequestBody TrackedRequest request) {
        return tracker.update(user.id(), id, request);
    }

    @PatchMapping("/{id}/status")
    public TrackedResponse move(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id,
                                @Valid @RequestBody StatusRequest request) {
        return tracker.move(user.id(), id, request.status());
    }

    /** BE-TRACK-05. */
    @PutMapping("/{id}/cover-letter")
    public TrackedResponse keepLetter(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id,
                                      @Valid @RequestBody LetterRequest request) {
        return tracker.keepLetter(user.id(), id, request.text());
    }

    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void delete(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id) {
        tracker.delete(user.id(), id);
    }

    @PostMapping("/{id}/notes")
    @ResponseStatus(HttpStatus.CREATED)
    public TrackedResponse addNote(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id,
                                   @Valid @RequestBody NoteRequest request) {
        return tracker.addNote(user.id(), id, request.text());
    }

    @PutMapping("/{id}/notes/{noteId}")
    public TrackedResponse editNote(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id, @PathVariable UUID noteId,
                                    @Valid @RequestBody NoteRequest request) {
        return tracker.editNote(user.id(), id, noteId, request.text());
    }

    @DeleteMapping("/{id}/notes/{noteId}")
    public TrackedResponse deleteNote(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id, @PathVariable UUID noteId) {
        return tracker.deleteNote(user.id(), id, noteId);
    }

    @PostMapping("/{id}/events")
    @ResponseStatus(HttpStatus.CREATED)
    public TrackedResponse addEvent(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id,
                                    @Valid @RequestBody EventRequest request) {
        return tracker.addEvent(user.id(), id, request);
    }

    @PutMapping("/{id}/events/{eventId}")
    public TrackedResponse editEvent(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id, @PathVariable UUID eventId,
                                     @Valid @RequestBody EventRequest request) {
        return tracker.editEvent(user.id(), id, eventId, request);
    }

    @DeleteMapping("/{id}/events/{eventId}")
    public TrackedResponse deleteEvent(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id, @PathVariable UUID eventId) {
        return tracker.deleteEvent(user.id(), id, eventId);
    }
}
