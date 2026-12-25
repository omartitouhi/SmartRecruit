package com.smartrecruit.application.aiinterview;

import com.smartrecruit.application.aiinterview.AiInterviewDtos.Announcement;
import com.smartrecruit.application.aiinterview.AiInterviewDtos.FormRequest;
import com.smartrecruit.application.aiinterview.AiInterviewDtos.InvitationRequest;
import com.smartrecruit.application.aiinterview.AiInterviewDtos.InvitationResult;
import com.smartrecruit.application.aiinterview.AiInterviewDtos.MyInterview;
import com.smartrecruit.application.aiinterview.AiInterviewDtos.ReviewRequest;
import com.smartrecruit.application.aiinterview.AiInterviewDtos.SetupRequest;
import com.smartrecruit.application.aiinterview.AiInterviewDtos.SetupResponse;
import com.smartrecruit.application.aiinterview.AiInterviewDtos.StartRequest;
import com.smartrecruit.application.aiinterview.AiInterviewDtos.TeamInterview;
import com.smartrecruit.application.aiinterview.AiInterviewDtos.TeamSummary;
import com.smartrecruit.application.aiinterview.AiInterviewRecordings.Sound;
import com.smartrecruit.application.security.AuthenticatedUser;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.CacheControl;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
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
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.util.List;
import java.util.UUID;

/** First interview led by the AI (BE-AIINT-01 to 05), docs/API_CONTRACTS.md §7.18. */
@RestController
@RequestMapping("/api/v1/applications/ai-interviews")
@RequiredArgsConstructor
public class AiInterviewController {

    private final AiInterviewInvitations invitations;
    private final AiInterviewService interviews;

    // ---- Offer ----

    /** Public: read before applying, with or without an account. */
    @GetMapping("/jobs/{jobId}/announcement")
    public Announcement announcement(@PathVariable UUID jobId) {
        return invitations.announcement(jobId);
    }

    @GetMapping("/jobs/{jobId}/setup")
    @PreAuthorize("hasRole('RECRUITER')")
    public SetupResponse setup(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID jobId) {
        return invitations.setup(user.id(), jobId);
    }

    @PutMapping("/jobs/{jobId}/setup")
    @PreAuthorize("hasRole('RECRUITER')")
    public SetupResponse save(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID jobId, @Valid @RequestBody SetupRequest request) {
        return invitations.save(user.id(), jobId, request);
    }

    @PostMapping("/jobs/{jobId}/invitations")
    @PreAuthorize("hasRole('RECRUITER')")
    public InvitationResult invite(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID jobId,
                                   @Valid @RequestBody InvitationRequest request) {
        return invitations.invite(user.id(), jobId, request.applicationIds());
    }

    @GetMapping("/jobs/{jobId}")
    @PreAuthorize("hasRole('RECRUITER')")
    public List<TeamSummary> ofJob(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID jobId) {
        return interviews.ofJob(user.id(), jobId);
    }

    // ---- Candidate ----

    @GetMapping("/me")
    @PreAuthorize("hasRole('CANDIDATE')")
    public List<MyInterview> mine(@AuthenticationPrincipal AuthenticatedUser user) {
        return interviews.mine(user.id());
    }

    @GetMapping("/me/{applicationId}")
    @PreAuthorize("hasRole('CANDIDATE')")
    public MyInterview mine(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID applicationId) {
        return interviews.mine(user.id(), applicationId);
    }

    @PostMapping("/me/{applicationId}/start")
    @PreAuthorize("hasRole('CANDIDATE')")
    public MyInterview start(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID applicationId,
                             @Valid @RequestBody StartRequest request) {
        return interviews.start(user.id(), applicationId, request);
    }

    @PostMapping(path = "/me/{applicationId}/answers", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    @PreAuthorize("hasRole('CANDIDATE')")
    public MyInterview answer(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID applicationId, @RequestParam int step,
                              @RequestParam(defaultValue = "") String answer,
                              @RequestParam(name = "audio", required = false) MultipartFile audio) throws IOException {
        return interviews.answer(user.id(), applicationId, step, answer, audio == null || audio.isEmpty() ? null : audio.getBytes());
    }

    @PostMapping("/me/{applicationId}/form")
    @PreAuthorize("hasRole('CANDIDATE')")
    public MyInterview submitForm(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID applicationId,
                                  @Valid @RequestBody FormRequest request) {
        return interviews.submitForm(user.id(), applicationId, request.answers());
    }

    @DeleteMapping("/me/{applicationId}/consent")
    @PreAuthorize("hasRole('CANDIDATE')")
    public MyInterview withdrawConsent(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID applicationId) {
        return interviews.withdrawConsent(user.id(), applicationId);
    }

    // ---- Company ----

    @GetMapping("/{applicationId}")
    @PreAuthorize("hasRole('RECRUITER')")
    public TeamInterview ofApplication(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID applicationId) {
        return interviews.ofApplication(user.id(), applicationId);
    }

    @PutMapping("/{applicationId}/review")
    @PreAuthorize("hasRole('RECRUITER')")
    public TeamInterview review(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID applicationId,
                                @Valid @RequestBody ReviewRequest request) {
        return interviews.review(user.id(), applicationId, request);
    }

    @GetMapping("/{applicationId}/recordings/{step}")
    @PreAuthorize("hasAnyRole('CANDIDATE', 'RECRUITER')")
    public ResponseEntity<byte[]> recording(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID applicationId,
                                            @PathVariable int step) {
        Sound sound = interviews.recording(user, applicationId, step);
        return ResponseEntity.ok().contentType(MediaType.parseMediaType(sound.contentType())).cacheControl(CacheControl.noStore())
                .header("X-Content-Type-Options", "nosniff").body(sound.content());
    }
}
