package com.smartrecruit.application.controller;

import com.smartrecruit.application.dto.EventDtos.EventRequest;
import com.smartrecruit.application.dto.EventDtos.EventResponse;
import com.smartrecruit.application.dto.EventDtos.Registration;
import com.smartrecruit.application.security.AuthenticatedUser;
import com.smartrecruit.application.service.RecruitmentEventService;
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

/** BE-EVT-01: recruiting events. */
@RestController
@RequestMapping("/api/v1/events")
@RequiredArgsConstructor
public class RecruitmentEventController {

    private final RecruitmentEventService events;

    @GetMapping
    @PreAuthorize("hasRole('CANDIDATE')")
    public List<EventResponse> upcoming(@AuthenticationPrincipal AuthenticatedUser user) {
        return events.upcoming(user.id());
    }

    @GetMapping("/company")
    @PreAuthorize("hasRole('RECRUITER')")
    public List<EventResponse> ofCompany(@AuthenticationPrincipal AuthenticatedUser user) {
        return events.ofCompany(user.id());
    }

    @PostMapping
    @PreAuthorize("hasRole('RECRUITER')")
    @ResponseStatus(HttpStatus.CREATED)
    public EventResponse create(@AuthenticationPrincipal AuthenticatedUser user, @Valid @RequestBody EventRequest request) {
        return events.create(user.id(), request);
    }

    @PutMapping("/{id}")
    @PreAuthorize("hasRole('RECRUITER')")
    public EventResponse update(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id, @Valid @RequestBody EventRequest request) {
        return events.update(user.id(), id, request);
    }

    @PostMapping("/{id}/cancellation")
    @PreAuthorize("hasRole('RECRUITER')")
    public EventResponse cancel(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id) {
        return events.cancel(user.id(), id);
    }

    @GetMapping("/{id}/registrations")
    @PreAuthorize("hasRole('RECRUITER')")
    public List<Registration> registrations(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id) {
        return events.registrations(user.id(), id);
    }

    @PutMapping("/{id}/registration")
    @PreAuthorize("hasRole('CANDIDATE')")
    public EventResponse register(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id) {
        return events.register(user.id(), id);
    }

    @DeleteMapping("/{id}/registration")
    @PreAuthorize("hasRole('CANDIDATE')")
    public EventResponse unregister(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id) {
        return events.unregister(user.id(), id);
    }
}
