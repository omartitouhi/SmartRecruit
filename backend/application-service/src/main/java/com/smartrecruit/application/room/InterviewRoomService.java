package com.smartrecruit.application.room;

import com.smartrecruit.application.client.CandidateNamesClient;
import com.smartrecruit.application.client.CompanyDirectoryClient;
import com.smartrecruit.application.client.CompanyDirectoryClient.CompanySummary;
import com.smartrecruit.application.client.JobDirectoryClient;
import com.smartrecruit.application.client.JobDirectoryClient.JobSummary;
import com.smartrecruit.application.exception.ApiException;
import com.smartrecruit.application.model.Application;
import com.smartrecruit.application.model.ApplicationStatus;
import com.smartrecruit.application.model.Interview;
import com.smartrecruit.application.repository.ApplicationRepository;
import com.smartrecruit.application.repository.NotificationRepository;
import com.smartrecruit.application.room.RoomDtos.ChatMessage;
import com.smartrecruit.application.room.RoomDtos.IceServer;
import com.smartrecruit.application.room.RoomDtos.JoinResponse;
import com.smartrecruit.application.room.RoomDtos.MediaState;
import com.smartrecruit.application.room.RoomDtos.Participant;
import com.smartrecruit.application.room.RoomDtos.RoomInfo;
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

/** BE-INT-05: who may enter the video room of an interview, when, and what its participants exchange. */
@Service
@RequiredArgsConstructor
public class InterviewRoomService {

    /** Every browser sends its image to every other one: beyond this, a home connection does not follow. */
    static final int MAX_PARTICIPANTS = 6;
    /** A participant who has not synced for this long is gone (closed laptop, lost network). */
    static final Duration ABSENT_AFTER = Duration.ofSeconds(20);
    /** Nothing of a call is kept longer than this, chat included. */
    static final Duration RETENTION = Duration.ofHours(24);
    static final int MAX_CHAT_MESSAGES = 500;

    private static final String NOTIFICATION = "INTERVIEW_ROOM_WAITING";

    private final ApplicationRepository applications;
    private final RoomPeerRepository peers;
    private final RoomMessageRepository messages;
    private final CompanyDirectoryClient companies;
    private final CandidateNamesClient candidateNames;
    private final JobDirectoryClient jobs;
    private final NotificationService notificationService;
    private final NotificationRepository notifications;
    private final InterviewRoomProperties properties;
    private final Clock clock;

    /** 403 for anyone but the candidate and the company's recruiters, 409 without a confirmed interview held in the app. */
    public RoomInfo info(AuthenticatedUser user, UUID applicationId) {
        Application application = find(applicationId);
        requireParticipant(user, application);
        Interview interview = requireRoom(application);
        return new RoomInfo(application.getId(), application.getJobId(), application.getCandidateId(),
                orNull(() -> jobs.find(application.getJobId()).map(JobSummary::title).orElse(null)),
                candidateName(application.getCandidateId()), interview.getType(), interview.getScheduledAt(),
                interview.minutes(), opensAt(interview), closesAt(interview), isOpen(interview));
    }

    /** 409 outside the opening hours or when the room is full. The other side is told when someone is waiting for them. */
    @Transactional
    public JoinResponse join(AuthenticatedUser user, UUID applicationId, MediaState media) {
        Application application = find(applicationId);
        CompanySummary company = requireParticipant(user, application);
        Interview interview = requireRoom(application);
        if (!isOpen(interview)) {
            throw new ApiException(HttpStatus.CONFLICT, "La salle d'entretien n'est pas ouverte");
        }
        peers.deleteByUser(applicationId, user.id());
        List<RoomPeer> present = present(applicationId);
        if (present.size() >= MAX_PARTICIPANTS) {
            throw new ApiException(HttpStatus.CONFLICT, "La salle d'entretien est complète");
        }
        boolean candidate = company == null;
        // As in the message thread, the candidate deals with the company: recruiters appear under its name.
        String name = candidate ? candidateName(user.id()) : company.name();
        Instant now = clock.instant();
        RoomPeer peer = peers.save(RoomPeer.builder().id(UUID.randomUUID()).applicationId(applicationId).userId(user.id())
                .candidate(candidate).displayName(name == null ? candidate ? "Candidat" : "Recruteur" : name)
                .micOn(media.micOn()).camOn(media.camOn()).sharing(media.sharing()).joinedAt(now).lastSeenAt(now).build());
        if (present.stream().noneMatch(other -> other.isCandidate() != candidate)) {
            tellTheOtherSide(application, interview, candidate);
        }
        return new JoinResponse(peer.getId(), iceServers(user.id()));
    }

    @Transactional
    public SyncResponse sync(AuthenticatedUser user, UUID applicationId, UUID peerId, SyncRequest request) {
        RoomPeer peer = requirePeer(user, applicationId, peerId);
        // An interview cancelled or moved during the call closes the room.
        Interview interview = requireRoom(find(applicationId));
        if (!isOpen(interview)) {
            throw new ApiException(HttpStatus.CONFLICT, "La salle d'entretien n'est pas ouverte");
        }
        peer.setLastSeenAt(clock.instant());
        peer.setMicOn(request.media().micOn());
        peer.setCamOn(request.media().camOn());
        peer.setSharing(request.media().sharing());
        peers.saveAndFlush(peer);
        if (!request.received().isEmpty()) {
            messages.deleteReceived(peerId, request.received());
        }
        List<Participant> participants = present(applicationId).stream()
                .map(p -> new Participant(p.getId(), p.getDisplayName(), p.isCandidate(), p.getId().equals(peerId),
                        p.isMicOn(), p.isCamOn(), p.isSharing())).toList();
        List<Signal> signals = messages.findByToPeerOrderByIdAsc(peerId).stream()
                .map(m -> new Signal(m.getId(), m.getFromPeer(), m.getContent())).toList();
        List<ChatMessage> chat = messages.countByApplicationIdAndToPeerIsNull(applicationId) == request.chatCount() ? null
                : messages.findByApplicationIdAndToPeerIsNullOrderByIdAsc(applicationId).stream()
                .map(m -> new ChatMessage(m.getId(), m.getFromPeer(), m.getAuthor(), m.getContent(), m.getSentAt())).toList();
        return new SyncResponse(participants, signals, chat, closesAt(interview));
    }

    @Transactional
    public void signal(AuthenticatedUser user, UUID applicationId, UUID peerId, SignalRequest request) {
        requirePeer(user, applicationId, peerId);
        peers.findById(request.to()).filter(target -> target.getApplicationId().equals(applicationId))
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "Ce participant a quitté la salle"));
        messages.save(RoomMessage.builder().applicationId(applicationId).fromPeer(peerId).toPeer(request.to())
                .content(request.data()).sentAt(clock.instant()).build());
    }

    @Transactional
    public void chat(AuthenticatedUser user, UUID applicationId, UUID peerId, String content) {
        RoomPeer peer = requirePeer(user, applicationId, peerId);
        if (messages.countByApplicationIdAndToPeerIsNull(applicationId) >= MAX_CHAT_MESSAGES) {
            throw new ApiException(HttpStatus.CONFLICT, "La discussion a atteint sa taille maximale");
        }
        messages.save(RoomMessage.builder().applicationId(applicationId).fromPeer(peerId).author(peer.getDisplayName())
                .content(content.strip()).sentAt(clock.instant()).build());
    }

    /** Idempotent: leaving twice, or a room already emptied, is fine. */
    @Transactional
    public void leave(AuthenticatedUser user, UUID applicationId, UUID peerId) {
        peers.findById(peerId)
                .filter(peer -> peer.getApplicationId().equals(applicationId) && peer.getUserId().equals(user.id()))
                .ifPresent(peers::delete);
    }

    @Transactional
    public void purge() {
        Instant before = clock.instant().minus(RETENTION);
        messages.deleteSentBefore(before);
        peers.deleteUnseenSince(before);
    }

    private Application find(UUID applicationId) {
        return applications.findById(applicationId)
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "Candidature introuvable"));
    }

    /** @return the company of the recruiter, null for the candidate */
    private CompanySummary requireParticipant(AuthenticatedUser user, Application application) {
        if ("CANDIDATE".equals(user.role())) {
            if (!application.getCandidateId().equals(user.id())) {
                throw new ApiException(HttpStatus.FORBIDDEN, "Cette candidature ne vous appartient pas");
            }
            return null;
        }
        return companies.findByMember(user.id()).filter(company -> company.id().equals(application.getCompanyId()))
                .orElseThrow(() -> new ApiException(HttpStatus.FORBIDDEN, "Cette offre n'appartient pas à votre entreprise"));
    }

    private static Interview requireRoom(Application application) {
        Interview interview = application.getInterview();
        if (application.getStatus() != ApplicationStatus.INTERVIEW || interview == null || !interview.confirmed()) {
            throw new ApiException(HttpStatus.CONFLICT, "Aucun entretien confirmé pour cette candidature");
        }
        if (!interview.heldInApp()) {
            throw new ApiException(HttpStatus.CONFLICT, "Cet entretien ne se déroule pas dans SmartRecruit");
        }
        return interview;
    }

    /** The caller's own live connection: 404 once replaced by another window, or after a long absence. */
    private RoomPeer requirePeer(AuthenticatedUser user, UUID applicationId, UUID peerId) {
        return peers.findById(peerId)
                .filter(peer -> peer.getApplicationId().equals(applicationId) && peer.getUserId().equals(user.id()))
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "Vous n'êtes plus dans la salle d'entretien"));
    }

    private List<RoomPeer> present(UUID applicationId) {
        return peers.findByApplicationIdAndLastSeenAtAfterOrderByJoinedAtAsc(applicationId, clock.instant().minus(ABSENT_AFTER));
    }

    private Instant opensAt(Interview interview) {
        return interview.getScheduledAt().minus(properties.openBefore());
    }

    private Instant closesAt(Interview interview) {
        return interview.getScheduledAt().plus(Duration.ofMinutes(interview.minutes())).plus(properties.closeAfter());
    }

    private boolean isOpen(Interview interview) {
        Instant now = clock.instant();
        return !now.isBefore(opensAt(interview)) && now.isBefore(closesAt(interview));
    }

    private String candidateName(UUID candidateId) {
        return orNull(() -> candidateNames.find(candidateId).map(name -> (name.firstName() + " " + name.lastName()).strip())
                .orElse(null));
    }

    /** Titles and names are a comfort: the call goes on without them when their service is down. */
    private static String orNull(Supplier<String> lookup) {
        try {
            return lookup.get();
        } catch (ApiException e) {
            return null;
        }
    }

    /** Once per interview and per person, however many times someone reconnects. */
    private void tellTheOtherSide(Application application, Interview interview, boolean candidateArrived) {
        String link = "/interviews/" + application.getId();
        List<UUID> recipients;
        if (!candidateArrived) {
            recipients = List.of(application.getCandidateId());
        } else if (interview.getProposedBy() != null) {
            recipients = List.of(interview.getProposedBy());
        } else {
            try {
                recipients = companies.members(application.getCompanyId());
            } catch (ApiException e) {
                recipients = List.of();
            }
        }
        String text = candidateArrived ? "Le candidat vous attend dans la salle d'entretien"
                : "Le recruteur vous attend dans la salle d'entretien";
        recipients.stream()
                .filter(id -> !notifications.existsByUserIdAndTypeAndLinkAndCreatedAtAfter(id, NOTIFICATION, link, opensAt(interview)))
                .forEach(id -> notificationService.notify(id, NOTIFICATION, text, link));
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
