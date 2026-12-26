package com.smartrecruit.application.mentoring;

import com.smartrecruit.application.client.CodeRunnerClient;
import com.smartrecruit.application.mentoring.MentoringDtos.Booking;
import com.smartrecruit.application.mentoring.MentoringDtos.BookingRequest;
import com.smartrecruit.application.mentoring.MentoringDtos.FeedbackRequest;
import com.smartrecruit.application.mentoring.MentoringDtos.Mentor;
import com.smartrecruit.application.mentoring.MentoringDtos.MentorSession;
import com.smartrecruit.application.mentoring.MentoringDtos.MentoringRoom;
import com.smartrecruit.application.mentoring.MentoringDtos.ProfileRequest;
import com.smartrecruit.application.mentoring.MentoringDtos.ProfileResponse;
import com.smartrecruit.application.mentoring.MentoringDtos.RatingRequest;
import com.smartrecruit.application.mentoring.MentoringDtos.SlotsRequest;
import com.smartrecruit.application.room.RoomCodeService;
import com.smartrecruit.application.room.RoomDtos.ChatRequest;
import com.smartrecruit.application.room.RoomDtos.JoinResponse;
import com.smartrecruit.application.room.RoomDtos.MediaState;
import com.smartrecruit.application.room.RoomDtos.RunRequest;
import com.smartrecruit.application.room.RoomDtos.SignalRequest;
import com.smartrecruit.application.room.RoomDtos.SyncRequest;
import com.smartrecruit.application.room.RoomDtos.SyncResponse;
import com.smartrecruit.application.room.VideoRoomService;
import com.smartrecruit.application.security.AuthenticatedUser;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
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
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.UUID;

/** Mentoring: the mentor (BE-MENT-01), the candidate (BE-MENT-02) and their video room (BE-MENT-03), same as the one of an interview. */
@RestController
@RequestMapping("/api/v1/mentoring")
@RequiredArgsConstructor
public class MentoringController {

    private final MentoringService mentoring;
    private final VideoRoomService rooms;
    private final RoomCodeService code;

    /** 204 for a recruiter who is not a mentor. */
    @GetMapping("/me")
    @PreAuthorize("hasRole('RECRUITER')")
    public ResponseEntity<ProfileResponse> profile(@AuthenticationPrincipal AuthenticatedUser user) {
        ProfileResponse profile = mentoring.profile(user.id());
        return profile == null ? ResponseEntity.noContent().build() : ResponseEntity.ok(profile);
    }

    @PutMapping("/me")
    @PreAuthorize("hasRole('RECRUITER')")
    public ProfileResponse saveProfile(@AuthenticationPrincipal AuthenticatedUser user, @Valid @RequestBody ProfileRequest request) {
        return mentoring.saveProfile(user.id(), request);
    }

    @GetMapping("/me/sessions")
    @PreAuthorize("hasRole('RECRUITER')")
    public List<MentorSession> mentorSessions(@AuthenticationPrincipal AuthenticatedUser user) {
        return mentoring.ofMentor(user.id());
    }

    @PostMapping("/me/sessions")
    @PreAuthorize("hasRole('RECRUITER')")
    @ResponseStatus(HttpStatus.CREATED)
    public List<MentorSession> addSlots(@AuthenticationPrincipal AuthenticatedUser user, @Valid @RequestBody SlotsRequest request) {
        return mentoring.addSlots(user.id(), request);
    }

    @DeleteMapping("/me/sessions/{id}")
    @PreAuthorize("hasRole('RECRUITER')")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void cancel(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id) {
        mentoring.cancel(user.id(), id);
    }

    @PutMapping("/me/sessions/{id}/feedback")
    @PreAuthorize("hasRole('RECRUITER')")
    public MentorSession feedback(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id, @Valid @RequestBody FeedbackRequest request) {
        return mentoring.giveFeedback(user.id(), id, request.feedback());
    }

    @GetMapping("/mentors")
    @PreAuthorize("hasRole('CANDIDATE')")
    public List<Mentor> mentors() {
        return mentoring.mentors();
    }

    @GetMapping("/bookings")
    @PreAuthorize("hasRole('CANDIDATE')")
    public List<Booking> bookings(@AuthenticationPrincipal AuthenticatedUser user) {
        return mentoring.bookings(user.id());
    }

    @PutMapping("/sessions/{id}/booking")
    @PreAuthorize("hasRole('CANDIDATE')")
    public Booking book(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id, @Valid @RequestBody BookingRequest request) {
        return mentoring.book(user.id(), id, request);
    }

    @DeleteMapping("/sessions/{id}/booking")
    @PreAuthorize("hasRole('CANDIDATE')")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void giveUp(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id) {
        mentoring.giveUp(user.id(), id);
    }

    @PutMapping("/sessions/{id}/rating")
    @PreAuthorize("hasRole('CANDIDATE')")
    public Booking rate(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id, @Valid @RequestBody RatingRequest request) {
        return mentoring.rate(user.id(), id, request);
    }

    @GetMapping("/sessions/{id}/room")
    @PreAuthorize("hasAnyRole('CANDIDATE', 'RECRUITER')")
    public MentoringRoom room(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id) {
        return mentoring.room(user, id);
    }

    @PostMapping("/sessions/{id}/room/peers")
    @PreAuthorize("hasAnyRole('CANDIDATE', 'RECRUITER')")
    @ResponseStatus(HttpStatus.CREATED)
    public JoinResponse join(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id, @Valid @RequestBody MediaState media) {
        return mentoring.join(user, id, media);
    }

    @PostMapping("/sessions/{id}/room/peers/{peerId}/sync")
    @PreAuthorize("hasAnyRole('CANDIDATE', 'RECRUITER')")
    public SyncResponse sync(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id, @PathVariable UUID peerId,
                             @Valid @RequestBody SyncRequest request) {
        return mentoring.sync(user, id, peerId, request);
    }

    @PostMapping("/sessions/{id}/room/peers/{peerId}/signals")
    @PreAuthorize("hasAnyRole('CANDIDATE', 'RECRUITER')")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void signal(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id, @PathVariable UUID peerId,
                       @Valid @RequestBody SignalRequest request) {
        rooms.signal(user, id, peerId, request);
    }

    @PostMapping("/sessions/{id}/room/peers/{peerId}/chat")
    @PreAuthorize("hasAnyRole('CANDIDATE', 'RECRUITER')")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void chat(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id, @PathVariable UUID peerId,
                     @Valid @RequestBody ChatRequest request) {
        rooms.chat(user, id, peerId, request.content());
    }

    @PostMapping("/sessions/{id}/room/peers/{peerId}/run")
    @PreAuthorize("hasAnyRole('CANDIDATE', 'RECRUITER')")
    public CodeRunnerClient.Result run(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id, @PathVariable UUID peerId,
                                       @Valid @RequestBody RunRequest request) {
        return code.run(user, id, peerId, request);
    }

    @DeleteMapping("/sessions/{id}/room/peers/{peerId}")
    @PreAuthorize("hasAnyRole('CANDIDATE', 'RECRUITER')")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void leave(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id, @PathVariable UUID peerId) {
        rooms.leave(user, id, peerId);
    }
}
