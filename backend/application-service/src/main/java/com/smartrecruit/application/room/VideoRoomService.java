package com.smartrecruit.application.room;

import com.smartrecruit.application.exception.ApiException;
import com.smartrecruit.application.repository.NotificationRepository;
import com.smartrecruit.application.room.RoomDtos.ChatMessage;
import com.smartrecruit.application.room.RoomDtos.IceServer;
import com.smartrecruit.application.room.RoomDtos.JoinResponse;
import com.smartrecruit.application.room.RoomDtos.MediaState;
import com.smartrecruit.application.room.RoomDtos.Participant;
import com.smartrecruit.application.room.RoomDtos.Signal;
import com.smartrecruit.application.room.RoomDtos.SignalRequest;
import com.smartrecruit.application.room.RoomDtos.SyncRequest;
import com.smartrecruit.application.room.RoomDtos.SyncResponse;
import com.smartrecruit.application.security.AuthenticatedUser;
import com.smartrecruit.application.service.NotificationService;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Base64;
import java.util.List;
import java.util.UUID;
import java.util.function.Supplier;

/** What every video room of the application shares (BE-INT-05, BE-MENT-03): its hours, its participants and what they exchange. */
@Service
@RequiredArgsConstructor
public class VideoRoomService {

    /** Every browser sends its image to every other one: beyond this, a home connection does not follow. */
    static final int MAX_PARTICIPANTS = 6;
    /** A participant who has not synced for this long is gone (closed laptop, lost network). */
    static final Duration ABSENT_AFTER = Duration.ofSeconds(20);
    /** Nothing of a call is kept longer than this, chat included. */
    static final Duration RETENTION = Duration.ofHours(24);
    static final int MAX_CHAT_MESSAGES = 500;

    private static final String NOTIFICATION = "INTERVIEW_ROOM_WAITING";

    private final RoomPeerRepository peers;
    private final RoomMessageRepository messages;
    private final NotificationService notificationService;
    private final NotificationRepository notifications;
    private final InterviewRoomProperties properties;
    private final Clock clock;

    /**
     * A meeting that has a room.
     *
     * @param id   of the application or of the mentoring session, which its participants and messages are filed under
     * @param link of the room in the web application
     */
    public record Meeting(UUID id, Instant startsAt, int minutes, String link) {
    }

    /** @param candidate the side: the other one is told when someone of this side waits alone */
    public record Guest(boolean candidate, String name) {
    }

    /** 409 outside the opening hours or when the room is full. {@code otherSide} is told {@code waiting} when nobody of it is there. */
    @Transactional
    public JoinResponse join(AuthenticatedUser user, Meeting meeting, Guest guest, MediaState media, String waiting,
                             Supplier<List<UUID>> otherSide) {
        requireOpen(meeting);
        peers.deleteByUser(meeting.id(), user.id());
        List<RoomPeer> present = present(meeting.id());
        if (present.size() >= MAX_PARTICIPANTS) {
            throw new ApiException(HttpStatus.CONFLICT, "La salle d'entretien est complète");
        }
        Instant now = clock.instant();
        RoomPeer peer = peers.save(RoomPeer.builder().id(UUID.randomUUID()).applicationId(meeting.id()).userId(user.id())
                .candidate(guest.candidate()).displayName(guest.name())
                .micOn(media.micOn()).camOn(media.camOn()).sharing(media.sharing()).joinedAt(now).lastSeenAt(now).build());
        if (present.stream().noneMatch(other -> other.isCandidate() != guest.candidate())) {
            // Once per meeting and per person, however many times someone reconnects.
            otherSide.get().stream()
                    .filter(id -> !notifications.existsByUserIdAndTypeAndLinkAndCreatedAtAfter(id, NOTIFICATION, meeting.link(), opensAt(meeting)))
                    .forEach(id -> notificationService.notify(id, NOTIFICATION, waiting, meeting.link()));
        }
        return new JoinResponse(peer.getId(), iceServers(user.id()));
    }

    /** {@code current}: the meeting as it is now, asked only once the caller is known to be in the room. */
    @Transactional
    public SyncResponse sync(AuthenticatedUser user, UUID roomId, UUID peerId, SyncRequest request,
                             Supplier<Meeting> current) {
        RoomPeer peer = requirePeer(user, roomId, peerId);
        // A meeting cancelled or moved during the call closes the room.
        Meeting meeting = current.get();
        requireOpen(meeting);
        peer.setLastSeenAt(clock.instant());
        peer.setMicOn(request.media().micOn());
        peer.setCamOn(request.media().camOn());
        peer.setSharing(request.media().sharing());
        peers.saveAndFlush(peer);
        if (!request.received().isEmpty()) {
            messages.deleteReceived(peerId, request.received());
        }
        List<Participant> participants = present(roomId).stream()
                .map(p -> new Participant(p.getId(), p.getDisplayName(), p.isCandidate(), p.getId().equals(peerId),
                        p.isMicOn(), p.isCamOn(), p.isSharing())).toList();
        List<Signal> signals = messages.findByToPeerOrderByIdAsc(peerId).stream()
                .map(m -> new Signal(m.getId(), m.getFromPeer(), m.getContent())).toList();
        List<ChatMessage> chat = messages.countByApplicationIdAndToPeerIsNull(roomId) == request.chatCount() ? null
                : messages.findByApplicationIdAndToPeerIsNullOrderByIdAsc(roomId).stream()
                .map(m -> new ChatMessage(m.getId(), m.getFromPeer(), m.getAuthor(), m.getContent(), m.getSentAt())).toList();
        return new SyncResponse(participants, signals, chat, closesAt(meeting));
    }

    @Transactional
    public void signal(AuthenticatedUser user, UUID roomId, UUID peerId, SignalRequest request) {
        requirePeer(user, roomId, peerId);
        peers.findById(request.to()).filter(target -> target.getApplicationId().equals(roomId))
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "Ce participant a quitté la salle"));
        messages.save(RoomMessage.builder().applicationId(roomId).fromPeer(peerId).toPeer(request.to())
                .content(request.data()).sentAt(clock.instant()).build());
    }

    @Transactional
    public void chat(AuthenticatedUser user, UUID roomId, UUID peerId, String content) {
        RoomPeer peer = requirePeer(user, roomId, peerId);
        if (messages.countByApplicationIdAndToPeerIsNull(roomId) >= MAX_CHAT_MESSAGES) {
            throw new ApiException(HttpStatus.CONFLICT, "La discussion a atteint sa taille maximale");
        }
        messages.save(RoomMessage.builder().applicationId(roomId).fromPeer(peerId).author(peer.getDisplayName())
                .content(content.strip()).sentAt(clock.instant()).build());
    }

    /** Idempotent: leaving twice, or a room already emptied, is fine. */
    @Transactional
    public void leave(AuthenticatedUser user, UUID roomId, UUID peerId) {
        peers.findById(peerId)
                .filter(peer -> peer.getApplicationId().equals(roomId) && peer.getUserId().equals(user.id()))
                .ifPresent(peers::delete);
    }

    @Transactional
    public void purge() {
        Instant before = clock.instant().minus(RETENTION);
        messages.deleteSentBefore(before);
        peers.deleteUnseenSince(before);
    }

    /** The caller's own live connection: 404 once replaced by another window, or after a long absence. */
    RoomPeer requirePeer(AuthenticatedUser user, UUID roomId, UUID peerId) {
        return peers.findById(peerId)
                .filter(peer -> peer.getApplicationId().equals(roomId) && peer.getUserId().equals(user.id()))
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "Vous n'êtes plus dans la salle d'entretien"));
    }

    private List<RoomPeer> present(UUID roomId) {
        return peers.findByApplicationIdAndLastSeenAtAfterOrderByJoinedAtAsc(roomId, clock.instant().minus(ABSENT_AFTER));
    }

    public Instant opensAt(Meeting meeting) {
        return meeting.startsAt().minus(properties.openBefore());
    }

    public Instant closesAt(Meeting meeting) {
        return meeting.startsAt().plus(Duration.ofMinutes(meeting.minutes())).plus(properties.closeAfter());
    }

    public boolean isOpen(Meeting meeting) {
        Instant now = clock.instant();
        return !now.isBefore(opensAt(meeting)) && now.isBefore(closesAt(meeting));
    }

    private void requireOpen(Meeting meeting) {
        if (!isOpen(meeting)) {
            throw new ApiException(HttpStatus.CONFLICT, "La salle d'entretien n'est pas ouverte");
        }
    }

    /** STUN as configured, and TURN with credentials that expire (coturn {@code use-auth-secret}). */
    private List<IceServer> iceServers(UUID userId) {
        List<IceServer> servers = new ArrayList<>();
        if (!properties.stunUrls().isEmpty()) {
            servers.add(new IceServer(properties.stunUrls(), null, null));
        }
        if (!properties.turnUrls().isEmpty() && properties.turnSecret() != null && !properties.turnSecret().isBlank()) {
            String username = clock.instant().plus(properties.turnCredentialTtl()).getEpochSecond() + ":" + userId;
            servers.add(new IceServer(properties.turnUrls(), username, hmacSha1(properties.turnSecret(), username)));
        }
        return servers;
    }

    /** SHA-1 is imposed by the TURN REST API that coturn implements. */
    private static String hmacSha1(String secret, String value) {
        try {
            Mac mac = Mac.getInstance("HmacSHA1");
            mac.init(new SecretKeySpec(secret.getBytes(StandardCharsets.UTF_8), "HmacSHA1"));
            return Base64.getEncoder().encodeToString(mac.doFinal(value.getBytes(StandardCharsets.UTF_8)));
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException(e);
        }
    }
}
