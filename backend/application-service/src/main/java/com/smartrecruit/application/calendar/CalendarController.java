package com.smartrecruit.application.calendar;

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
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

/** BE-INT-04: the recruiter's calendar connections (Google Agenda, Outlook). */
@RestController
@RequestMapping("/api/v1/calendar")
@PreAuthorize("hasRole('RECRUITER')")
@RequiredArgsConstructor
public class CalendarController {

    private final CalendarConnectionService service;

    @GetMapping("/connections")
    public List<CalendarConnectionResponse> connections(@AuthenticationPrincipal AuthenticatedUser user) {
        return service.connections(user.id());
    }

    /** 503 when the provider is not configured on the server, 404 for an unknown provider. */
    @PostMapping("/{provider}/authorize")
    public AuthorizationUrlResponse authorize(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable String provider) {
        return new AuthorizationUrlResponse(service.authorize(user.id(), CalendarProvider.fromSlug(provider)));
    }

    /** The SPA hands back the {@code code} and {@code state} received on the redirect URI. */
    @PostMapping("/{provider}/callback")
    public CalendarConnectionResponse callback(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable String provider,
                                               @Valid @RequestBody CalendarCallbackRequest request) {
        return service.complete(user.id(), CalendarProvider.fromSlug(provider), request.code(), request.state());
    }

    @DeleteMapping("/{provider}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void disconnect(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable String provider) {
        service.disconnect(user.id(), CalendarProvider.fromSlug(provider));
    }
}
