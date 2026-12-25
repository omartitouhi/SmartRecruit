package com.smartrecruit.application.room;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.smartrecruit.application.client.CodeRunnerClient;
import com.smartrecruit.application.model.InterviewType;
import com.smartrecruit.application.security.RawText;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

/** Bodies of the video room of an interview (BE-INT-05). */
public final class RoomDtos {

    private RoomDtos() {
    }

    /** What the waiting page shows; {@code open} is computed by the server clock. */
    public record RoomInfo(UUID applicationId, UUID jobId, UUID candidateId, String jobTitle, String candidateName,
                           InterviewType type, Instant scheduledAt, int durationMinutes, Instant opensAt, Instant closesAt,
                           boolean open) {
    }

    public record MediaState(boolean micOn, boolean camOn, boolean sharing) {
    }

    /** Same shape as {@code RTCIceServer}: handed as is to the browser. */
    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record IceServer(List<String> urls, String username, String credential) {
    }

    public record JoinResponse(UUID peerId, List<IceServer> iceServers) {
    }

    public record Participant(UUID peerId, String displayName, boolean candidate, boolean me, boolean micOn, boolean camOn,
                              boolean sharing) {
    }

    /** @param received ids of the signals already handled, deleted; @param chatCount chat messages already shown */
    public record SyncRequest(@NotNull MediaState media, @NotNull @Size(max = 500) List<@NotNull Long> received, long chatCount) {
    }

    public record Signal(long id, UUID from, String data) {
    }

    public record ChatMessage(long id, UUID from, String author, String content, Instant sentAt) {
    }

    /** {@code chat} is null when the caller already has every message. */
    public record SyncResponse(List<Participant> participants, List<Signal> signals, List<ChatMessage> chat, Instant closesAt) {
    }

    /** {@code data}: session description or ICE candidate as JSON, only ever read by the other browser's WebRTC API. */
    public record SignalRequest(@NotNull UUID to, @RawText @NotBlank @Size(max = RoomMessage.CONTENT_MAX) String data) {
    }

    /** Code of the shared editor (BE-CODE-04), run as is and stored nowhere. */
    public record RunRequest(@NotNull(message = "Choisissez un langage") CodeRunnerClient.Language language,
                             @RawText @NotNull(message = "Le code est obligatoire")
                             @Size(max = 50_000, message = "Le code ne doit pas dépasser 50 000 caractères") String code,
                             @RawText @Size(max = 20_000, message = "Une entrée ne doit pas dépasser 20 000 caractères") String input) {
    }

    public record ChatRequest(@NotBlank(message = "Écrivez un message")
                              @Size(max = 2000, message = "Un message ne doit pas dépasser 2000 caractères") String content) {
    }
}
