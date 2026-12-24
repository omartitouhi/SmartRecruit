package com.smartrecruit.job.controller;

import com.smartrecruit.job.model.JobReport;
import com.smartrecruit.job.security.AuthenticatedUser;
import com.smartrecruit.job.service.JobReportService;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import java.util.UUID;

/** BE-ADMIN-04: a candidate reports a published offer. */
@RestController
@PreAuthorize("hasRole('CANDIDATE')")
@RequiredArgsConstructor
public class JobReportController {

    public record ReportRequest(@NotNull(message = "Choisissez un motif") JobReport.Reason reason,
                                @Size(max = 1000, message = "1000 caractères au plus") String comment) {
    }

    private final JobReportService reports;

    @PostMapping("/api/v1/jobs/{id}/reports")
    @ResponseStatus(HttpStatus.CREATED)
    public void report(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id, @Valid @RequestBody ReportRequest request) {
        reports.report(user.id(), id, request.reason(), request.comment());
    }
}
