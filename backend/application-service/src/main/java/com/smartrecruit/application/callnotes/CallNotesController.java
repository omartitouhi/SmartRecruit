package com.smartrecruit.application.callnotes;

import com.smartrecruit.application.callnotes.CallNotesDtos.CallNotesState;
import com.smartrecruit.application.callnotes.CallNotesDtos.ConsentRequest;
import com.smartrecruit.application.callnotes.CallNotesDtos.MyNotes;
import com.smartrecruit.application.callnotes.CallNotesDtos.TeamNotes;
import com.smartrecruit.application.exception.ApiException;
import com.smartrecruit.application.security.AuthenticatedUser;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import java.io.IOException;
import java.io.InputStream;
import java.util.List;
import java.util.UUID;

/** Notes of the AI on a live interview (BE-NOTES-01 to 04), docs/API_CONTRACTS.md §7.28. */
@RestController
@RequestMapping("/api/v1/applications")
@RequiredArgsConstructor
public class CallNotesController {

    /** One minute of WAV, 16 bits, mono, 16 kHz. */
    static final int MAX_WAV_BYTES = 60 * 32_000 + 1024;
    /** A passage waits for the previous ones, and is sent again when the network comes back. */
    static final int MAX_SECONDS_AGO = 1800;

    private final CallNotesService notes;

    // ---- In the room ----

    @GetMapping("/{id}/interview/notes/state")
    @PreAuthorize("hasAnyRole('CANDIDATE', 'RECRUITER')")
    public CallNotesState state(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id) {
        return notes.state(user, id);
    }

    @PostMapping("/{id}/interview/notes/request")
    @PreAuthorize("hasRole('RECRUITER')")
    public CallNotesState request(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id) {
        return notes.request(user, id);
    }

    @PutMapping("/{id}/interview/notes/consent")
    @PreAuthorize("hasRole('CANDIDATE')")
    public CallNotesState answer(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id, @Valid @RequestBody ConsentRequest request) {
        return notes.answer(user, id, request.agreed());
    }

    @PostMapping("/{id}/interview/notes/stop")
    @PreAuthorize("hasAnyRole('CANDIDATE', 'RECRUITER')")
    public CallNotesState stop(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id) {
        return notes.stop(user, id);
    }

    /** Body: the WAV of the microphone of the caller, never stored. */
    @PutMapping("/{id}/interview/notes/passages/{passageId}")
    @PreAuthorize("hasAnyRole('CANDIDATE', 'RECRUITER')")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void add(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id, @PathVariable UUID passageId,
                    @RequestParam double secondsAgo, InputStream body) throws IOException {
        if (!(secondsAgo >= 0 && secondsAgo <= MAX_SECONDS_AGO)) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "Ce passage est trop ancien");
        }
        byte[] wav = body.readNBytes(MAX_WAV_BYTES + 1);
        if (wav.length > MAX_WAV_BYTES) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "Une minute au plus par passage");
        }
        notes.add(user, id, passageId, secondsAgo, wav);
    }

    // ---- Afterwards ----

    @GetMapping("/{id}/interview/notes")
    @PreAuthorize("hasRole('RECRUITER')")
    public TeamNotes ofTeam(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id, @RequestParam(required = false) Integer round) {
        return notes.ofTeam(user, id, round);
    }

    @PostMapping("/{id}/interview/notes/draft")
    @PreAuthorize("hasRole('RECRUITER')")
    @ResponseStatus(HttpStatus.ACCEPTED)
    public void prepareDraft(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id, @RequestParam(required = false) Integer round) {
        notes.prepareDraft(user, id, round);
    }

    @GetMapping("/interview-notes/me")
    @PreAuthorize("hasRole('CANDIDATE')")
    public List<MyNotes> mine(@AuthenticationPrincipal AuthenticatedUser user) {
        return notes.mine(user.id());
    }

    @DeleteMapping("/{id}/interview/notes/{round}")
    @PreAuthorize("hasRole('CANDIDATE')")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void erase(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id, @PathVariable int round) {
        notes.erase(user.id(), id, round);
    }
}
