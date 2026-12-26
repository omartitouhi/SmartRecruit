package com.smartrecruit.application.callnotes;

import com.smartrecruit.application.callnotes.CallNotes.Status;
import com.smartrecruit.application.callnotes.CallNotesDtos.CallNotesState;
import com.smartrecruit.application.callnotes.CallNotesDtos.MyNotes;
import com.smartrecruit.application.callnotes.CallNotesDtos.TeamNotes;
import com.smartrecruit.application.client.AiCallNotesClient;
import com.smartrecruit.application.client.AuditClient;
import com.smartrecruit.application.exception.ApiException;
import com.smartrecruit.application.model.Application;
import com.smartrecruit.application.room.InterviewRoomService;
import com.smartrecruit.application.room.RoomDtos.RoomInfo;
import com.smartrecruit.application.security.AuthenticatedUser;
import com.smartrecruit.application.security.HtmlSanitizer;
import com.smartrecruit.application.service.NotificationService;
import lombok.RequiredArgsConstructor;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.Consumer;

/**
 * BE-NOTES-01 to 04: the company proposes that the AI takes notes during a live interview, the candidate agrees or not, and may
 * stop or erase everything whenever they want. Only text is kept. Nothing here scores the candidate or changes the application.
 */
@Service
@RequiredArgsConstructor
public class CallNotesService {

    static final int RETENTION_DAYS = 180;
    static final int MAX_PASSAGES = 1500;

    private static final Set<Status> CAN_AGREE = Set.of(Status.REQUESTED, Status.REFUSED);

    private final CallNotesRepository notes;
    private final CallPassageRepository passages;
    private final CallNotesDrafts drafts;
    private final InterviewRoomService rooms;
    private final AiCallNotesClient ai;
    private final NotificationService notifications;
    private final AuditClient audit;
    private final TransactionTemplate transaction;
    private final Clock clock;

    /** One passage at a time for each person: a browser sends them one after the other. */
    private final Set<UUID> transcribing = ConcurrentHashMap.newKeySet();

    // ---- In the room ----

    CallNotesState state(AuthenticatedUser user, UUID applicationId) {
        return stateOf(rooms.participant(user, applicationId));
    }

    private CallNotesState stateOf(Application application) {
        CallNotes found = current(application).orElse(null);
        return new CallNotesState(ai.available(), found == null ? null : found.getStatus(), found == null ? null : found.getAgreedAt(),
                notes.roundsWithText(application.getId()), RETENTION_DAYS);
    }

    /** Before or during the interview. A refusal is final for the company: it is not asked twice. */
    CallNotesState request(AuthenticatedUser recruiter, UUID applicationId) {
        Application application = rooms.participant(recruiter, applicationId);
        RoomInfo room = rooms.info(recruiter, applicationId);
        Instant now = clock.instant();
        if (!now.isBefore(room.closesAt())) {
            throw conflict("Cet entretien est terminé");
        }
        if (!ai.available()) {
            throw new ApiException(HttpStatus.SERVICE_UNAVAILABLE, "La transcription n'est pas installée");
        }
        CallNotes known = current(application).orElse(null);
        if (known == null) {
            try {
                notes.saveAndFlush(CallNotes.builder().id(UUID.randomUUID()).applicationId(applicationId).round(application.round())
                        .jobId(application.getJobId()).companyId(application.getCompanyId()).candidateId(application.getCandidateId())
                        .jobTitle(room.jobTitle()).status(Status.REQUESTED).requestedBy(recruiter.id()).requestedAt(now)
                        .closesAt(room.closesAt()).deleteAfter(room.closesAt().plus(Duration.ofDays(RETENTION_DAYS))).build());
            } catch (DataIntegrityViolationException e) {
                // A colleague asked at the same moment.
                return stateOf(application);
            }
        } else {
            change(known, found -> {
                if (found.getStatus() == Status.REFUSED || found.getStatus() == Status.ERASED) {
                    throw conflict("Le candidat ne souhaite pas de notes de l'IA");
                }
                if (found.getStatus() == Status.STOPPED) {
                    found.setStatus(Status.REQUESTED);
                    found.setRequestedBy(recruiter.id());
                    found.setRequestedAt(now);
                }
                found.setClosesAt(room.closesAt());
            });
        }
        if (known == null) {
            notifications.notify(application.getCandidateId(), "CALL_NOTES",
                    "Le recruteur propose que l'IA prenne des notes pendant votre entretien : à vous de choisir", "/interviews/" + applicationId);
        }
        return stateOf(application);
    }

    CallNotesState answer(AuthenticatedUser candidate, UUID applicationId, boolean agreed) {
        Application application = rooms.participant(candidate, applicationId);
        change(required(application), found -> {
            if (!CAN_AGREE.contains(found.getStatus()) || !agreed && found.getStatus() == Status.REFUSED) {
                throw conflict("Cette demande n'attend plus de réponse");
            }
            found.setStatus(agreed ? Status.AGREED : Status.REFUSED);
            if (agreed) {
                found.setAgreedAt(clock.instant());
            }
        });
        audit.record(candidate.id(), agreed ? "CALL_NOTES_AGREED" : "CALL_NOTES_REFUSED", "APPLICATION", applicationId);
        return stateOf(application);
    }

    /** By either side, at any time; nothing said afterwards is noted. */
    CallNotesState stop(AuthenticatedUser user, UUID applicationId) {
        Application application = rooms.participant(user, applicationId);
        change(required(application), found -> {
            if (found.getStatus() == Status.AGREED) {
                found.setStatus(isCandidate(user) ? Status.REFUSED : Status.STOPPED);
            }
        });
        audit.record(user.id(), "CALL_NOTES_STOPPED", "APPLICATION", applicationId);
        return stateOf(application);
    }

    /**
     * BE-NOTES-02: what the caller has just said. The sound is transcribed, then forgotten.
     *
     * @param id         chosen by the browser, so that a passage sent twice is stored once
     * @param secondsAgo when it began: the clocks of the browsers cannot be compared
     */
    void add(AuthenticatedUser user, UUID applicationId, UUID id, double secondsAgo, byte[] wav) {
        Instant now = clock.instant();
        Application application = rooms.participant(user, applicationId);
        CallNotes found = required(application);
        if (found.getStatus() != Status.AGREED || !rooms.isOpen(application)) {
            throw notNoting();
        }
        if (passages.existsById(id)) {
            return;
        }
        if (passages.countByNotesId(found.getId()) >= MAX_PASSAGES) {
            throw conflict("Les notes ont atteint leur taille maximale");
        }
        if (!transcribing.add(user.id())) {
            throw new ApiException(HttpStatus.TOO_MANY_REQUESTS, "Un passage est déjà en cours de transcription");
        }
        String text;
        try {
            text = HtmlSanitizer.toPlainText(ai.transcribe(wav)).strip();
        } finally {
            transcribing.remove(user.id());
        }
        if (text.isEmpty()) {
            return;
        }
        Instant said = now.minusMillis(Math.round(secondsAgo * 1000));
        change(found, notes -> {
            // Stopped or erased while the passage was being transcribed.
            if (notes.getStatus() != Status.AGREED) {
                throw notNoting();
            }
            passages.save(CallPassage.builder().id(id).notesId(notes.getId()).candidate(isCandidate(user))
                    .text(text.length() <= CallPassage.TEXT_MAX ? text : text.substring(0, CallPassage.TEXT_MAX))
                    .saidAt(said.isBefore(notes.getAgreedAt()) ? notes.getAgreedAt() : said).build());
            notes.setLastPassageAt(now);
            notes.setDeleteAfter(now.plus(Duration.ofDays(RETENTION_DAYS)));
        });
    }

    // ---- Afterwards ----

    TeamNotes ofTeam(AuthenticatedUser recruiter, UUID applicationId, Integer round) {
        Application application = rooms.participant(recruiter, applicationId);
        CallNotes found = notes.findByApplicationIdAndRound(applicationId, round == null ? application.round() : round)
                .orElseThrow(CallNotesService::unknown);
        audit.record(recruiter.id(), "CALL_NOTES_VIEWED", "APPLICATION", applicationId);
        return TeamNotes.from(found, found.getRound() == application.round(), passages.findByNotesIdOrderBySaidAtAscIdAsc(found.getId()));
    }

    /** Asking again after more was said makes a new draft; the previous one stays until it is ready. */
    void prepareDraft(AuthenticatedUser recruiter, UUID applicationId, Integer round) {
        Application application = rooms.participant(recruiter, applicationId);
        CallNotes found = notes.findByApplicationIdAndRound(applicationId, round == null ? application.round() : round)
                .orElseThrow(CallNotesService::unknown);
        if (passages.countByNotesId(found.getId()) == 0) {
            throw conflict("Rien n'a été noté pendant cet entretien");
        }
        boolean[] started = new boolean[1];
        change(found, notes -> {
            started[0] = !notes.isDraftPending();
            if (started[0]) {
                notes.setDraftPending(true);
                notes.setDraftRequestedAt(clock.instant());
            }
        });
        if (started[0]) {
            drafts.prepare(found.getId());
        }
    }

    public List<MyNotes> mine(UUID candidateId) {
        return notes.findByCandidateIdOrderByRequestedAtDesc(candidateId).stream()
                .map(found -> MyNotes.from(found, passages.findByNotesIdOrderBySaidAtAscIdAsc(found.getId()))).toList();
    }

    /** BE-NOTES-04: the candidate takes back their agreement. The text and the draft are erased at once. */
    void erase(UUID candidateId, UUID applicationId, int round) {
        CallNotes found = notes.findByApplicationIdAndRound(applicationId, round).filter(mine -> mine.getCandidateId().equals(candidateId))
                .orElseThrow(CallNotesService::unknown);
        change(found, notes -> {
            notes.setStatus(Status.ERASED);
            notes.setDraft(null);
            notes.setDraftPending(false);
            notes.setLastPassageAt(null);
            passages.deleteByNotesId(notes.getId());
        });
        audit.record(candidateId, "CALL_NOTES_ERASED", "APPLICATION", applicationId);
    }

    // ---- Retention ----

    @Transactional
    public void purge() {
        Instant now = clock.instant();
        passages.deleteExpired(now);
        notes.deleteExpired(now);
    }

    @Transactional
    public void eraseCandidate(UUID candidateId) {
        passages.deleteByCandidateId(candidateId);
        notes.deleteByCandidateId(candidateId);
    }

    // ---- Rules ----

    private void change(CallNotes known, Consumer<CallNotes> change) {
        transaction.executeWithoutResult(status -> change.accept(notes.findLocked(known.getId()).orElseThrow(CallNotesService::unknown)));
    }

    private Optional<CallNotes> current(Application application) {
        return notes.findByApplicationIdAndRound(application.getId(), application.round());
    }

    private CallNotes required(Application application) {
        return current(application).orElseThrow(CallNotesService::unknown);
    }

    private static boolean isCandidate(AuthenticatedUser user) {
        return "CANDIDATE".equals(user.role());
    }

    private static ApiException notNoting() {
        return conflict("Les notes de l'IA sont arrêtées");
    }

    private static ApiException conflict(String message) {
        return new ApiException(HttpStatus.CONFLICT, message);
    }

    private static ApiException unknown() {
        return new ApiException(HttpStatus.NOT_FOUND, "Aucune note de l'IA pour cet entretien");
    }
}
