package com.smartrecruit.application.reference;

import com.smartrecruit.application.reference.ReferenceDtos.AnswerRequest;
import com.smartrecruit.application.reference.ReferenceDtos.AskRequest;
import com.smartrecruit.application.reference.ReferenceDtos.Form;
import com.smartrecruit.application.reference.ReferenceDtos.MyReference;
import com.smartrecruit.application.reference.ReferenceDtos.MyRequest;
import com.smartrecruit.application.reference.ReferenceDtos.RefereeRequest;
import com.smartrecruit.application.reference.ReferenceDtos.TeamReferences;
import com.smartrecruit.application.reference.ReferenceDtos.TokenRequest;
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
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.UUID;

/** Reference checks: the company (BE-REF-01), the candidate (BE-REF-02) and the referee, who has no account (BE-REF-03). */
@RestController
@RequestMapping("/api/v1/applications")
@RequiredArgsConstructor
public class ReferenceController {

    private final ReferenceService references;

    @GetMapping("/{id}/references")
    @PreAuthorize("hasRole('RECRUITER')")
    public TeamReferences ofTeam(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id) {
        return references.ofTeam(user.id(), id);
    }

    @PutMapping("/{id}/references/request")
    @PreAuthorize("hasRole('RECRUITER')")
    public TeamReferences ask(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id, @Valid @RequestBody AskRequest request) {
        return references.ask(user.id(), id, request.wanted());
    }

    @GetMapping("/references/me")
    @PreAuthorize("hasRole('CANDIDATE')")
    public List<MyRequest> mine(@AuthenticationPrincipal AuthenticatedUser user) {
        return references.mine(user.id());
    }

    @PostMapping("/{id}/references")
    @PreAuthorize("hasRole('CANDIDATE')")
    @ResponseStatus(HttpStatus.CREATED)
    public MyReference add(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id, @Valid @RequestBody RefereeRequest request) {
        return references.add(user.id(), id, request);
    }

    @PostMapping("/{id}/references/{referenceId}/reminder")
    @PreAuthorize("hasRole('CANDIDATE')")
    public MyReference remind(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id, @PathVariable UUID referenceId) {
        return references.remind(user.id(), id, referenceId);
    }

    @DeleteMapping("/{id}/references/{referenceId}")
    @PreAuthorize("hasRole('CANDIDATE')")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void remove(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id, @PathVariable UUID referenceId) {
        references.remove(user.id(), id, referenceId);
    }

    /** Public: the token travels in the body, so that it stays out of the access logs. */
    @PostMapping("/references/form")
    public Form form(@Valid @RequestBody TokenRequest request) {
        return references.form(request.token());
    }

    @PostMapping("/references/answer")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void answer(@Valid @RequestBody AnswerRequest request) {
        references.answer(request);
    }

    @PostMapping("/references/refusal")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void refuse(@Valid @RequestBody TokenRequest request) {
        references.refuse(request.token());
    }
}
