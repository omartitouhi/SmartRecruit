package com.smartrecruit.application.room;

import com.smartrecruit.application.client.CodeRunnerClient;
import com.smartrecruit.application.room.RoomDtos.ChatRequest;
import com.smartrecruit.application.room.RoomDtos.JoinResponse;
import com.smartrecruit.application.room.RoomDtos.MediaState;
import com.smartrecruit.application.room.RoomDtos.RoomInfo;
import com.smartrecruit.application.room.RoomDtos.RunRequest;
import com.smartrecruit.application.room.RoomDtos.SignalRequest;
import com.smartrecruit.application.room.RoomDtos.SyncRequest;
import com.smartrecruit.application.room.RoomDtos.SyncResponse;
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

import java.util.UUID;

/**
 * BE-INT-05 — video room of a confirmed interview, for its candidate and the recruiters of the company. Browsers talk
 * to each other directly (WebRTC): this API only introduces them, carries the chat and tells who is there.
 */
@RestController
@RequestMapping("/api/v1/applications/{id}/interview/room")
@PreAuthorize("hasAnyRole('CANDIDATE', 'RECRUITER')")
@RequiredArgsConstructor
public class InterviewRoomController {

    private final InterviewRoomService interviews;
    private final VideoRoomService rooms;
    private final RoomCodeService code;

    @GetMapping
    public RoomInfo info(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id) {
        return interviews.info(user, id);
    }

    @PostMapping("/peers")
    @ResponseStatus(HttpStatus.CREATED)
    public JoinResponse join(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id,
                             @Valid @RequestBody MediaState media) {
        return interviews.join(user, id, media);
    }

    /** Called about every second by each participant: heartbeat, media state, and what arrived meanwhile. */
    @PostMapping("/peers/{peerId}/sync")
    public SyncResponse sync(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id, @PathVariable UUID peerId,
                             @Valid @RequestBody SyncRequest request) {
        return interviews.sync(user, id, peerId, request);
    }

    @PostMapping("/peers/{peerId}/signals")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void signal(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id, @PathVariable UUID peerId,
                       @Valid @RequestBody SignalRequest request) {
        rooms.signal(user, id, peerId, request);
    }

    @PostMapping("/peers/{peerId}/chat")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void chat(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id, @PathVariable UUID peerId,
                     @Valid @RequestBody ChatRequest request) {
        rooms.chat(user, id, peerId, request.content());
    }

    /** The shared editor (BE-CODE-04): its text goes from browser to browser, only a run comes through here. */
    @PostMapping("/peers/{peerId}/run")
    public CodeRunnerClient.Result run(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id,
                                       @PathVariable UUID peerId, @Valid @RequestBody RunRequest request) {
        return code.run(user, id, peerId, request);
    }

    @DeleteMapping("/peers/{peerId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void leave(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id, @PathVariable UUID peerId) {
        rooms.leave(user, id, peerId);
    }
}
