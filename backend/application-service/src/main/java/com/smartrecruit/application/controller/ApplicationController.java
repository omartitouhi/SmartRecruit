package com.smartrecruit.application.controller;

import com.smartrecruit.application.dto.ApplicationResponse;
import com.smartrecruit.application.dto.ApplyRequest;
import com.smartrecruit.application.dto.InterviewConfirmRequest;
import com.smartrecruit.application.dto.InterviewProposalRequest;
import com.smartrecruit.application.dto.InterviewRequest;
import com.smartrecruit.application.dto.MatchScoreDto;
import com.smartrecruit.application.dto.NoteRequest;
import com.smartrecruit.application.dto.NoteResponse;
import com.smartrecruit.application.dto.NoteSummary;
import com.smartrecruit.application.dto.PendingApplicationResponse;
import com.smartrecruit.application.dto.PipelineDtos.BulkMoveRequest;
import com.smartrecruit.application.dto.PipelineDtos.BulkMoveResponse;
import com.smartrecruit.application.dto.StatusChangeRequest;
import com.smartrecruit.application.dto.UpcomingInterviewResponse;
import com.smartrecruit.application.model.Application;
import com.smartrecruit.application.security.AuthenticatedUser;
import com.smartrecruit.application.service.ApplicationNoteService;
import com.smartrecruit.application.service.ApplicationExport;
import com.smartrecruit.application.service.ApplicationService;
import com.smartrecruit.application.service.PendingApplicationService;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import lombok.RequiredArgsConstructor;
import com.smartrecruit.application.exception.ApiException;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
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
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;

@RestController
@RequestMapping("/api/v1/applications")
@RequiredArgsConstructor
public class ApplicationController {

    private final ApplicationService applicationService;
    private final ApplicationExport applicationExport;
    private final ApplicationNoteService noteService;
    private final PendingApplicationService pendingApplications;

    /** BE-APP-01, with an optional cover letter (EXT-APP-01); 403 until the email is verified (BE-AUTH-08). */
    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    @PreAuthorize("hasRole('CANDIDATE')")
    public ApplicationResponse apply(@AuthenticationPrincipal AuthenticatedUser user, @Valid @RequestBody ApplyRequest request) {
        if (!user.emailVerified()) {
            throw new ApiException(HttpStatus.FORBIDDEN, AuthenticatedUser.EMAIL_NOT_VERIFIED);
        }
        return ApplicationResponse.from(applicationService.apply(user.id(), request));
    }

    /** BE-APP-11: application of a candidate who has not verified their email yet, sent when they do; 409 once verified. */
    @PostMapping("/pending")
    @ResponseStatus(HttpStatus.ACCEPTED)
    @PreAuthorize("hasRole('CANDIDATE')")
    public PendingApplicationResponse applyOnceVerified(@AuthenticationPrincipal AuthenticatedUser user, @Valid @RequestBody ApplyRequest request) {
        if (user.emailVerified()) {
            throw new ApiException(HttpStatus.CONFLICT, "Votre adresse e-mail est déjà vérifiée : postulez directement");
        }
        return PendingApplicationResponse.from(pendingApplications.save(user.id(), request));
    }

    /** BE-APP-11. */
    @GetMapping("/pending")
    @PreAuthorize("hasRole('CANDIDATE')")
    public List<PendingApplicationResponse> pending(@AuthenticationPrincipal AuthenticatedUser user) {
        return pendingApplications.of(user.id()).stream().map(PendingApplicationResponse::from).toList();
    }

    /** BE-APP-03, each application with its team notes summary (EXT-APP-03). */
    @GetMapping
    @PreAuthorize("hasAnyRole('RECRUITER', 'ADMIN')")
    public List<ApplicationResponse> receivedFor(@AuthenticationPrincipal AuthenticatedUser user, @RequestParam UUID jobId) {
        List<Application> received = applicationService.receivedFor(user, jobId);
        Map<UUID, NoteSummary> notes = noteService.summaries(received.stream().map(Application::getId).toList());
        return received.stream()
                .map(application -> ApplicationResponse.forTeam(application,
                        notes.getOrDefault(application.getId(), NoteSummary.NONE)))
                .toList();
    }

    /** AI-COPILOT-01: candidates interviewed for another offer of the company, then rejected; latest first, 500 at most. */
    @GetMapping("/past-finalists")
    @PreAuthorize("hasRole('RECRUITER')")
    public List<ApplicationResponse> pastFinalists(@AuthenticationPrincipal AuthenticatedUser user, @RequestParam UUID jobId) {
        List<Application> finalists = applicationService.pastFinalists(user.id(), jobId);
        Map<UUID, NoteSummary> notes = noteService.summaries(finalists.stream().map(Application::getId).toList());
        return finalists.stream().map(application -> ApplicationResponse.forTeam(application,
                notes.getOrDefault(application.getId(), NoteSummary.NONE))).toList();
    }

    /** BE-DASH-04. */
    @GetMapping(value = "/export", produces = "text/csv;charset=UTF-8")
    @PreAuthorize("hasAnyRole('RECRUITER', 'ADMIN')")
    public ResponseEntity<String> export(@AuthenticationPrincipal AuthenticatedUser user, @RequestParam UUID jobId) {
        return ResponseEntity.ok()
                .header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"candidatures-" + jobId + ".csv\"")
                .body(applicationExport.csv(user, jobId));
    }

    @GetMapping("/me")
    @PreAuthorize("hasRole('CANDIDATE')")
    public List<ApplicationResponse> mine(@AuthenticationPrincipal AuthenticatedUser user) {
        if (user.emailVerified()) {
            pendingApplications.submit(user.id()); // those auth-service could not have sent when the email was verified
        }
        return applicationService.mine(user.id()).stream().map(ApplicationResponse::from).toList();
    }

    @GetMapping("/match-preview")
    @PreAuthorize("hasRole('CANDIDATE')")
    public MatchScoreDto matchPreview(@AuthenticationPrincipal AuthenticatedUser user, @RequestParam UUID jobId) {
        return applicationService.matchPreview(user.id(), jobId);
    }

    /** EXT-APP-02 — upcoming interviews of the recruiter's company. */
    @GetMapping("/interviews/upcoming")
    @PreAuthorize("hasRole('RECRUITER')")
    public List<UpcomingInterviewResponse> upcomingInterviews(@AuthenticationPrincipal AuthenticatedUser user) {
        return applicationService.upcomingInterviews(user.id()).stream().map(UpcomingInterviewResponse::from).toList();
    }

    /** BE-APP-04, with a message for the candidate (EXT-APP-01) and an optional interview (EXT-APP-02). */
    @PatchMapping("/{id}/status")
    @PreAuthorize("hasRole('RECRUITER')")
    public ApplicationResponse changeStatus(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id,
                                            @Valid @RequestBody StatusChangeRequest request) {
        Application changed = applicationService.changeStatus(user.id(), id, request.status(), request.stageId(), request.message(),
                request.interview(), request.rejectionReason());
        return ApplicationResponse.forTeam(changed, noteService.summaryOf(changed.getId()));
    }

    /** BE-PIPE-05: the same move for up to 100 applications; those that cannot move are listed with the reason. */
    @PostMapping("/bulk/moves")
    @PreAuthorize("hasRole('RECRUITER')")
    public BulkMoveResponse moveAll(@AuthenticationPrincipal AuthenticatedUser user, @Valid @RequestBody BulkMoveRequest request) {
        ApplicationService.BulkResult result = applicationService.moveAll(user.id(), request);
        Map<UUID, NoteSummary> notes = noteService.summaries(result.moved().stream().map(Application::getId).toList());
        return new BulkMoveResponse(result.moved().stream().map(application -> ApplicationResponse.forTeam(application,
                notes.getOrDefault(application.getId(), NoteSummary.NONE))).toList(), result.failed());
    }

    /** EXT-APP-02 — plans or reschedules the interview of an application in INTERVIEW. */
    @PutMapping("/{id}/interview")
    @PreAuthorize("hasRole('RECRUITER')")
    public ApplicationResponse scheduleInterview(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id,
                                                 @Valid @RequestBody InterviewRequest request) {
        Application scheduled = applicationService.scheduleInterview(user.id(), id, request);
        return ApplicationResponse.forTeam(scheduled, noteService.summaryOf(scheduled.getId()));
    }

    /** BE-INT-01 — proposes 1 to 5 interview slots to the candidate (replaces any previous proposal). */
    @PostMapping("/{id}/interview")
    @PreAuthorize("hasRole('RECRUITER')")
    public ApplicationResponse proposeInterview(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id,
                                                @Valid @RequestBody InterviewProposalRequest request) {
        Application proposed = applicationService.proposeInterview(user.id(), id, request);
        return ApplicationResponse.forTeam(proposed, noteService.summaryOf(proposed.getId()));
    }

    /** BE-COMP-09 — slots to propose, from the recruiter's weekly availability; empty without any. */
    @GetMapping("/{id}/interview/suggestions")
    @PreAuthorize("hasRole('RECRUITER')")
    public List<Instant> suggestSlots(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id,
                                      @RequestParam(defaultValue = "60") @Min(15) @Max(480) int durationMinutes) {
        return applicationService.suggestSlots(user.id(), id, durationMinutes);
    }

    /** BE-INT-01 — cancels the interview; the candidate is notified. */
    @DeleteMapping("/{id}/interview")
    @PreAuthorize("hasRole('RECRUITER')")
    public ApplicationResponse cancelInterview(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id) {
        Application cancelled = applicationService.cancelInterview(user.id(), id);
        return ApplicationResponse.forTeam(cancelled, noteService.summaryOf(cancelled.getId()));
    }

    /** BE-INT-02 — the candidate confirms one of the proposed slots; the company's recruiters are notified. */
    @PostMapping("/{id}/interview/confirm")
    @PreAuthorize("hasRole('CANDIDATE')")
    public ApplicationResponse confirmInterview(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id,
                                                @Valid @RequestBody InterviewConfirmRequest request) {
        return ApplicationResponse.from(applicationService.confirmInterview(user.id(), id, request.slotId()));
    }

    /** BE-INT-02 — the confirmed interview as an iCalendar file, for the candidate and the company's recruiters. */
    @GetMapping("/{id}/interview.ics")
    @PreAuthorize("hasAnyRole('CANDIDATE', 'RECRUITER')")
    public ResponseEntity<String> interviewCalendar(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id) {
        String calendar = applicationService.interviewCalendar(user, id);
        return ResponseEntity.ok()
                .contentType(new MediaType("text", "calendar", StandardCharsets.UTF_8))
                .header(HttpHeaders.CONTENT_DISPOSITION,
                        ContentDisposition.attachment().filename("entretien-" + id + ".ics").build().toString())
                .body(calendar);
    }

    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @PreAuthorize("hasRole('CANDIDATE')")
    public void withdraw(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id) {
        applicationService.withdraw(user.id(), id);
    }

    /** EXT-APP-03 — team notes, oldest first; never for the candidate. */
    @GetMapping("/{id}/notes")
    @PreAuthorize("hasAnyRole('RECRUITER', 'ADMIN')")
    public List<NoteResponse> notes(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id) {
        return noteService.list(user, id).stream().map(NoteResponse::from).toList();
    }

    @PostMapping("/{id}/notes")
    @ResponseStatus(HttpStatus.CREATED)
    @PreAuthorize("hasRole('RECRUITER')")
    public NoteResponse addNote(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id,
                                @Valid @RequestBody NoteRequest request) {
        return NoteResponse.from(noteService.add(user.id(), id, request));
    }

    @PutMapping("/{id}/notes/{noteId}")
    @PreAuthorize("hasRole('RECRUITER')")
    public NoteResponse updateNote(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id,
                                   @PathVariable UUID noteId, @Valid @RequestBody NoteRequest request) {
        return NoteResponse.from(noteService.update(user.id(), id, noteId, request));
    }

    @DeleteMapping("/{id}/notes/{noteId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @PreAuthorize("hasRole('RECRUITER')")
    public void deleteNote(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id,
                           @PathVariable UUID noteId) {
        noteService.delete(user.id(), id, noteId);
    }
}
