package com.smartrecruit.application.controller;

import com.smartrecruit.application.service.PendingApplicationService;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import java.util.UUID;

/** BE-APP-11: called by auth-service when a candidate verifies their email. */
@RestController
@RequestMapping("/internal/v1/candidates/{candidateId}/pending-applications")
@PreAuthorize("hasRole('SERVICE')")
@RequiredArgsConstructor
public class InternalPendingApplicationController {

    private final PendingApplicationService pendingApplications;

    @PostMapping("/submission")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void submit(@PathVariable UUID candidateId) {
        pendingApplications.submit(candidateId);
    }
}
