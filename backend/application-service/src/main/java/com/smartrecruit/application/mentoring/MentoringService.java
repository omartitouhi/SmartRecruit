package com.smartrecruit.application.mentoring;

import com.smartrecruit.application.client.CandidateNamesClient;
import com.smartrecruit.application.client.CandidateNamesClient.CandidateName;
import com.smartrecruit.application.client.CompanyDirectoryClient;
import com.smartrecruit.application.client.CompanyDirectoryClient.CompanySummary;
import com.smartrecruit.application.exception.ApiException;
import com.smartrecruit.application.mentoring.MentoringDtos.Booking;
import com.smartrecruit.application.mentoring.MentoringDtos.BookingRequest;
import com.smartrecruit.application.mentoring.MentoringDtos.Mentor;
import com.smartrecruit.application.mentoring.MentoringDtos.MentorSession;
import com.smartrecruit.application.mentoring.MentoringDtos.MentoringRoom;
import com.smartrecruit.application.mentoring.MentoringDtos.ProfileRequest;
import com.smartrecruit.application.mentoring.MentoringDtos.ProfileResponse;
import com.smartrecruit.application.mentoring.MentoringDtos.RatingRequest;
import com.smartrecruit.application.mentoring.MentoringDtos.Slot;
import com.smartrecruit.application.mentoring.MentoringDtos.SlotsRequest;
import com.smartrecruit.application.mentoring.MentoringSessionRepository.Reputation;
import com.smartrecruit.application.room.RoomDtos.JoinResponse;
import com.smartrecruit.application.room.RoomDtos.MediaState;
import com.smartrecruit.application.room.RoomDtos.SyncRequest;
import com.smartrecruit.application.room.RoomDtos.SyncResponse;
import com.smartrecruit.application.room.RoomMessageRepository;
import com.smartrecruit.application.room.RoomPeerRepository;
import com.smartrecruit.application.room.VideoRoomService;
import com.smartrecruit.application.room.VideoRoomService.Guest;
import com.smartrecruit.application.room.VideoRoomService.Meeting;
import com.smartrecruit.application.security.AuthenticatedUser;
import com.smartrecruit.application.service.NotificationService;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;

/** BE-MENT-01 to 03: recruiters offer slots, candidates book them for advice or a mock interview, both meet in the video room. */
@Service
@RequiredArgsConstructor
public class MentoringService {

    /** The slots are few: nobody should hold more of them than they can use. */
    static final int MAX_UPCOMING_BOOKINGS = 3;
    static final int MAX_FREE_SLOTS = 60;

    private static final String CANDIDATE_PAGE = "/candidate/mentoring";
    private static final String MENTOR_PAGE = "/recruiter/mentoring";

    private final MentorProfileRepository profiles;
    private final MentoringSessionRepository sessions;
    private final CompanyDirectoryClient companies;
    private final CandidateNamesClient names;
    private final NotificationService notifications;
    private final VideoRoomService rooms;
    private final RoomPeerRepository roomPeers;
    private final RoomMessageRepository roomMessages;
    private final Clock clock;

    // --- Mentor -----------------------------------------------------------------------------------------------------

    /** Null for a recruiter who never wrote one. */
    public ProfileResponse profile(UUID userId) {
        return profiles.findById(userId).map(this::present).orElse(null);
    }

    public ProfileResponse saveProfile(UUID userId, ProfileRequest request) {
        CompanySummary company = companies.findByMember(userId)
                .orElseThrow(() -> new ApiException(HttpStatus.FORBIDDEN, "Rejoignez d'abord une entreprise"));
        String name = names.findRecruiter(userId).map(MentoringService::fullName).filter(n -> !n.isBlank())
                .orElseThrow(() -> new ApiException(HttpStatus.CONFLICT, "Complétez d'abord votre nom dans votre profil"));
        MentorProfile profile = profiles.findById(userId)
                .orElseGet(() -> MentorProfile.builder().userId(userId).createdAt(clock.instant()).build());
        profile.setName(name);
        profile.setCompanyId(company.id());
        profile.setCompanyName(company.name());
        profile.setHeadline(request.headline().strip());
        profile.setBio(request.bio().strip());
        profile.setTopics(request.topics().stream().map(String::strip).distinct().toList());
        profile.setActive(request.active());
        return present(profiles.save(profile));
    }

    /** Sessions and free slots, the latest first. */
    public List<MentorSession> ofMentor(UUID userId) {
        Map<UUID, String> known = new HashMap<>();
        // ponytail: one call per candidate, a batch endpoint if a mentor reaches hundreds of them
        return sessions.ofMentor(userId, clock.instant()).stream()
                .map(s -> present(s, s.free() ? null : known.computeIfAbsent(s.getCandidateId(), this::candidateName))).toList();
    }

    /** All or nothing: 409 when a slot overlaps another one of the mentor. */
    @Transactional
    public List<MentorSession> addSlots(UUID userId, SlotsRequest request) {
        if (profiles.findById(userId).isEmpty()) {
            throw new ApiException(HttpStatus.CONFLICT, "Présentez-vous d'abord aux candidats");
        }
        Instant now = clock.instant();
        // A session under way still takes the time of the mentor.
        List<MentoringSession> taken = sessions.findByMentorIdAndStartsAtAfter(userId, now.minus(Duration.ofHours(2))).stream()
                .filter(s -> s.getCancelledAt() == null).collect(Collectors.toCollection(ArrayList::new));
        if (taken.stream().filter(MentoringSession::free).count() + request.startsAt().size() > MAX_FREE_SLOTS) {
            throw new ApiException(HttpStatus.CONFLICT, "%d créneaux libres au plus".formatted(MAX_FREE_SLOTS));
        }
        List<MentoringSession> added = new ArrayList<>();
        for (Instant start : request.startsAt()) {
            if (!start.isAfter(now)) {
                throw new ApiException(HttpStatus.BAD_REQUEST, "Un créneau doit être dans le futur");
            }
            MentoringSession slot = MentoringSession.builder().id(UUID.randomUUID()).mentorId(userId).startsAt(start)
                    .durationMinutes(request.durationMinutes()).build();
            if (taken.stream().anyMatch(s -> s.overlaps(start, slot.endsAt()))) {
                throw new ApiException(HttpStatus.CONFLICT, "Un de ces créneaux en chevauche un autre");
            }
            taken.add(slot);
            added.add(slot);
        }
        return sessions.saveAll(added).stream().map(s -> present(s, null)).toList();
    }

    /** Removes a free slot, calls off a booked session and tells the candidate. Idempotent. */
    @Transactional
    public void cancel(UUID userId, UUID id) {
        MentoringSession session = ofMentor(userId, id);
        if (session.free()) {
            sessions.delete(session);
            return;
        }
        if (session.getCancelledAt() != null) {
            return;
        }
        requireToCome(session);
        session.setCancelledAt(clock.instant());
        sessions.save(session);
        notifications.notify(session.getCandidateId(), "MENTORING_CANCELLED",
                mentorName(userId) + " a annulé votre séance de mentorat", CANDIDATE_PAGE);
    }

    /** The mentor may correct it; the candidate is told the first time only. */
    @Transactional
    public MentorSession giveFeedback(UUID userId, UUID id, String feedback) {
        MentoringSession session = held(ofMentor(userId, id));
        boolean first = session.getFeedback() == null;
        session.setFeedback(feedback.strip());
        sessions.save(session);
        if (first) {
            notifications.notify(session.getCandidateId(), "MENTORING_FEEDBACK",
                    mentorName(userId) + " vous a écrit ses conseils après votre séance", CANDIDATE_PAGE);
        }
        return present(session, candidateName(session.getCandidateId()));
    }

    // --- Candidate --------------------------------------------------------------------------------------------------

    /** Active mentors; those with a free slot first, the soonest slot first. */
    public List<Mentor> mentors() {
        List<MentorProfile> found = profiles.findTop200ByActiveTrueOrderByCreatedAtDesc();
        if (found.isEmpty()) {
            return List.of();
        }
        Instant now = clock.instant();
        List<UUID> ids = found.stream().map(MentorProfile::getUserId).toList();
        Map<UUID, List<Slot>> slots = sessions.findByMentorIdInAndCandidateIdIsNullAndStartsAtAfterOrderByStartsAtAsc(ids, now).stream()
                .collect(Collectors.groupingBy(MentoringSession::getMentorId,
                        Collectors.mapping(s -> new Slot(s.getId(), s.getStartsAt(), s.getDurationMinutes()), Collectors.toList())));
        Map<UUID, Reputation> reputations = reputations(ids);
        return found.stream().map(p -> {
            Reputation reputation = reputations.get(p.getUserId());
            return new Mentor(p.getUserId(), p.getName(), p.getCompanyId(), p.getCompanyName(), p.getHeadline(), p.getBio(), p.getTopics(),
                    reputation == null ? null : reputation.rating(), reputation == null ? 0 : reputation.sessions(),
                    slots.getOrDefault(p.getUserId(), List.of()));
        }).sorted((a, b) -> firstSlot(a).compareTo(firstSlot(b))).toList();
    }

    /** Sessions of the candidate, the latest first. */
    public List<Booking> bookings(UUID candidateId) {
        List<MentoringSession> found = sessions.findByCandidateIdOrderByStartsAtDesc(candidateId);
        Map<UUID, MentorProfile> mentors = profiles.findAllById(found.stream().map(MentoringSession::getMentorId).distinct().toList())
                .stream().collect(Collectors.toMap(MentorProfile::getUserId, Function.identity()));
        return found.stream().map(s -> booking(s, mentors.get(s.getMentorId()))).toList();
    }

    @Transactional
    public Booking book(UUID candidateId, UUID id, BookingRequest request) {
        MentoringSession slot = sessions.lock(id).orElseThrow(MentoringService::unknown);
        MentorProfile mentor = profiles.findById(slot.getMentorId()).filter(MentorProfile::isActive).orElseThrow(MentoringService::unknown);
        Instant now = clock.instant();
        if (!slot.free() || !slot.getStartsAt().isAfter(now)) {
            throw new ApiException(HttpStatus.CONFLICT, "Ce créneau vient d'être pris. Choisissez-en un autre");
        }
        List<MentoringSession> upcoming = sessions.findByCandidateIdOrderByStartsAtDesc(candidateId).stream()
                .filter(s -> s.getCancelledAt() == null && s.endsAt().isAfter(now)).toList();
        if (upcoming.size() >= MAX_UPCOMING_BOOKINGS) {
            throw new ApiException(HttpStatus.CONFLICT, "Vous avez déjà %d séances à venir".formatted(MAX_UPCOMING_BOOKINGS));
        }
        if (upcoming.stream().anyMatch(s -> s.overlaps(slot.getStartsAt(), slot.endsAt()))) {
            throw new ApiException(HttpStatus.CONFLICT, "Vous avez déjà une séance à cette heure");
        }
        slot.setCandidateId(candidateId);
        slot.setKind(request.kind());
        slot.setGoal(request.goal().strip());
        slot.setBookedAt(now);
        sessions.save(slot);
        notifications.notify(slot.getMentorId(), "MENTORING_BOOKED", request.kind() == MentoringSession.Kind.MOCK_INTERVIEW
                ? "Un candidat a réservé un entretien blanc avec vous" : "Un candidat a réservé une séance de conseil avec vous", MENTOR_PAGE);
        return booking(slot, mentor);
    }

    /** Gives the slot back to the other candidates. */
    @Transactional
    public void giveUp(UUID candidateId, UUID id) {
        MentoringSession session = ofCandidate(candidateId, id);
        if (session.getCancelledAt() != null) {
            throw new ApiException(HttpStatus.CONFLICT, "Cette séance est déjà annulée");
        }
        requireToCome(session);
        session.release();
        sessions.save(session);
        notifications.notify(session.getMentorId(), "MENTORING_CANCELLED",
                "Un candidat a annulé sa séance de mentorat : le créneau est de nouveau libre", MENTOR_PAGE);
    }

    @Transactional
    public Booking rate(UUID candidateId, UUID id, RatingRequest request) {
        MentoringSession session = held(ofCandidate(candidateId, id));
        session.setRating(request.rating());
        session.setRatingComment(request.comment() == null || request.comment().isBlank() ? null : request.comment().strip());
        return booking(sessions.save(session), profiles.findById(session.getMentorId()).orElse(null));
    }

    // --- Video room -------------------------------------------------------------------------------------------------

    public MentoringRoom room(AuthenticatedUser user, UUID id) {
        MentoringSession session = ofParticipant(user, id);
        Meeting meeting = meeting(session);
        return new MentoringRoom(id, session.getKind(), isCandidate(user) ? mentorName(session.getMentorId()) : candidateName(session.getCandidateId()),
                session.getStartsAt(), session.getDurationMinutes(), rooms.opensAt(meeting), rooms.closesAt(meeting), rooms.isOpen(meeting));
    }

    public JoinResponse join(AuthenticatedUser user, UUID id, MediaState media) {
        MentoringSession session = ofParticipant(user, id);
        Meeting meeting = meeting(session);
        boolean candidate = isCandidate(user);
        String name = candidate ? candidateName(user.id()) : mentorName(user.id());
        return rooms.join(user, meeting, new Guest(candidate, name == null ? "Candidat" : name), media,
                candidate ? "Le candidat vous attend pour votre séance de mentorat" : "Votre mentor vous attend dans la salle",
                () -> List.of(candidate ? session.getMentorId() : session.getCandidateId()));
    }

    public SyncResponse sync(AuthenticatedUser user, UUID id, UUID peerId, SyncRequest request) {
        return rooms.sync(user, id, peerId, request, () -> meeting(ofParticipant(user, id)));
    }

    // --- Accounts ---------------------------------------------------------------------------------------------------

    /** Right to be forgotten (BE-SEC-02): the coming sessions are given back, the past ones erased. */
    @Transactional
    public void eraseCandidate(UUID candidateId) {
        List<MentoringSession> found = sessions.findByCandidateIdOrderByStartsAtDesc(candidateId);
        if (found.isEmpty()) {
            return;
        }
        List<UUID> ids = found.stream().map(MentoringSession::getId).toList();
        roomPeers.deleteByApplicationIds(ids);
        roomMessages.deleteByApplicationIds(ids);
        for (MentoringSession session : found) {
            if (session.getCancelledAt() == null && session.getStartsAt().isAfter(clock.instant())) {
                giveUp(candidateId, session.getId());
            } else {
                sessions.delete(session);
            }
        }
    }

    // ----------------------------------------------------------------------------------------------------------------

    private static Instant firstSlot(Mentor mentor) {
        return mentor.slots().isEmpty() ? Instant.MAX : mentor.slots().getFirst().startsAt();
    }

    private Map<UUID, Reputation> reputations(List<UUID> ids) {
        return sessions.reputations(ids, clock.instant()).stream().collect(Collectors.toMap(Reputation::mentorId, Function.identity()));
    }

    private ProfileResponse present(MentorProfile p) {
        Reputation reputation = reputations(List.of(p.getUserId())).get(p.getUserId());
        return new ProfileResponse(p.getName(), p.getCompanyName(), p.getHeadline(), p.getBio(), p.getTopics(), p.isActive(),
                reputation == null ? null : reputation.rating(), reputation == null ? 0 : reputation.sessions());
    }

    private MentorSession present(MentoringSession s, String candidateName) {
        return new MentorSession(s.getId(), s.getStartsAt(), s.getDurationMinutes(), rooms.closesAt(at(s)), s.getKind(), s.getGoal(), candidateName,
                s.getCancelledAt() != null, s.getFeedback(), s.getRating(), s.getRatingComment());
    }

    private Booking booking(MentoringSession s, MentorProfile mentor) {
        return new Booking(s.getId(), s.getStartsAt(), s.getDurationMinutes(), rooms.closesAt(at(s)), s.getKind(), s.getGoal(),
                mentor == null ? null : mentor.getName(), mentor == null ? null : mentor.getCompanyName(), s.getCancelledAt() != null,
                s.getFeedback(), s.getRating(), s.getRatingComment());
    }

    private static Meeting at(MentoringSession session) {
        return new Meeting(session.getId(), session.getStartsAt(), session.getDurationMinutes(), "/mentoring/" + session.getId());
    }

    private static Meeting meeting(MentoringSession session) {
        if (session.getCancelledAt() != null) {
            throw new ApiException(HttpStatus.CONFLICT, "Cette séance est annulée");
        }
        return at(session);
    }

    private static boolean isCandidate(AuthenticatedUser user) {
        return "CANDIDATE".equals(user.role());
    }

    private MentoringSession ofParticipant(AuthenticatedUser user, UUID id) {
        return sessions.findById(id).filter(s -> !s.free() && user.id().equals(isCandidate(user) ? s.getCandidateId() : s.getMentorId()))
                .orElseThrow(MentoringService::unknown);
    }

    /** 404 for the session of someone else, so that its existence is not revealed. */
    private MentoringSession ofMentor(UUID userId, UUID id) {
        return sessions.lock(id).filter(s -> s.getMentorId().equals(userId)).orElseThrow(MentoringService::unknown);
    }

    private MentoringSession ofCandidate(UUID candidateId, UUID id) {
        return sessions.lock(id).filter(s -> candidateId.equals(s.getCandidateId())).orElseThrow(MentoringService::unknown);
    }

    private void requireToCome(MentoringSession session) {
        if (!session.getStartsAt().isAfter(clock.instant())) {
            throw new ApiException(HttpStatus.CONFLICT, "Cette séance a déjà commencé");
        }
    }

    private MentoringSession held(MentoringSession session) {
        if (session.free() || session.getCancelledAt() != null || session.getStartsAt().isAfter(clock.instant())) {
            throw new ApiException(HttpStatus.CONFLICT, "Cette séance n'a pas encore eu lieu");
        }
        return session;
    }

    private static ApiException unknown() {
        return new ApiException(HttpStatus.NOT_FOUND, "Séance introuvable");
    }

    private static String fullName(CandidateName name) {
        return ((name.firstName() == null ? "" : name.firstName()) + " " + (name.lastName() == null ? "" : name.lastName())).strip();
    }

    private String mentorName(UUID userId) {
        return profiles.findById(userId).map(MentorProfile::getName).orElse("Votre mentor");
    }

    /** Null when user-service is down: the session matters more than the name. */
    private String candidateName(UUID candidateId) {
        try {
            return names.find(candidateId).map(MentoringService::fullName).orElse(null);
        } catch (ApiException e) {
            return null;
        }
    }
}
