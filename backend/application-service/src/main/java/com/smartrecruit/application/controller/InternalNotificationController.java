package com.smartrecruit.application.controller;

import com.smartrecruit.application.service.NotificationService;
import com.smartrecruit.application.service.RecruiterNotifier;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import java.util.Set;
import java.util.UUID;

/**
 * In-app notifications asked by the other services (BE-JOB-07, BE-JOB-14, BE-JOB-15). Not routed by the api-gateway.
 * The events of {@link RecruiterNotifier#TYPES} follow the preferences of the recruiter and are also emailed.
 */
@RestController
@RequestMapping("/internal/v1/notifications")
@PreAuthorize("hasRole('SERVICE')")
@RequiredArgsConstructor
public class InternalNotificationController {

    /** {@code link}: path of the frontend, never another site. */
    public record NotificationRequest(
            @NotEmpty @Size(max = 500) Set<@NotNull UUID> userIds,
            @NotBlank @Size(max = 64) String type,
            @NotBlank @Size(max = 255) String message,
            @Size(max = 255) @Pattern(regexp = "/(?!/).*") String link) {
    }

    private final NotificationService notifications;
    private final RecruiterNotifier recruiters;

    @PostMapping
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void create(@Valid @RequestBody NotificationRequest request) {
        if (RecruiterNotifier.TYPES.contains(request.type())) {
            recruiters.notify(request.userIds(), request.type(), request.message(), request.link());
            return;
        }
        request.userIds().forEach(user -> notifications.notify(user, request.type(), request.message(), request.link()));
    }
}
