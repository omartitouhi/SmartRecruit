package com.smartrecruit.application.callnotes;

import com.smartrecruit.application.callnotes.CallNotes.CriterionEvidence;
import com.smartrecruit.application.callnotes.CallNotes.Draft;
import com.smartrecruit.application.callnotes.CallNotes.Point;
import com.smartrecruit.application.callnotes.CallNotes.Quote;
import com.smartrecruit.application.callnotes.CallNotes.Status;
import com.smartrecruit.application.client.AiCallNotesClient;
import com.smartrecruit.application.client.AiCallNotesClient.Criterion;
import com.smartrecruit.application.client.AiCallNotesClient.Passage;
import com.smartrecruit.application.model.Application;
import com.smartrecruit.application.repository.ApplicationRepository;
import com.smartrecruit.application.service.InterviewEvaluationService;
import com.smartrecruit.application.service.RecruiterNotifier;
import lombok.RequiredArgsConstructor;
import org.springframework.scheduling.annotation.Async;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

/** BE-NOTES-03: the draft of the AI, made from the text of the interview. It gives neither a score nor a recommendation. */
@Component
@RequiredArgsConstructor
public class CallNotesDrafts {

    /** Longer than the slowest preparation: a draft still pending then has nobody working on it. */
    private static final Duration RETRY_AFTER = Duration.ofMinutes(15);

    private final CallNotesRepository notes;
    private final CallPassageRepository passages;
    private final ApplicationRepository applications;
    private final InterviewEvaluationService evaluations;
    private final AiCallNotesClient ai;
    private final RecruiterNotifier notifier;
    private final TransactionTemplate transaction;
    private final Clock clock;

    @Async
    public void prepare(UUID notesId) {
        prepareNow(notesId);
    }

    /** Rooms that closed without anyone asking for the draft, and drafts ai-service could not make. */
    void prepareMissing() {
        Instant now = clock.instant();
        for (UUID id : notes.withoutDraft(Status.ERASED, now.minus(RETRY_AFTER), now)) {
            transaction.executeWithoutResult(status -> notes.findLocked(id).ifPresent(found -> {
                found.setDraftPending(true);
                found.setDraftRequestedAt(now);
            }));
            prepareNow(id);
        }
    }

    private void prepareNow(UUID notesId) {
        CallNotes asked = notes.findById(notesId).orElse(null);
        List<CallPassage> said = passages.findByNotesIdOrderBySaidAtAscIdAsc(notesId);
        Application application = asked == null ? null : applications.findById(asked.getApplicationId()).orElse(null);
        if (application == null || said.isEmpty()) {
            return;
        }
        List<Criterion> grid = evaluations.gridOf(application).stream()
                .map(criterion -> new Criterion(criterion.key(), criterion.label())).toList();
        List<Passage> text = said.stream().map(passage -> new Passage(passage.isCandidate() ? "CANDIDATE" : "COMPANY", passage.getText())).toList();
        ai.draft(asked.getJobTitle(), grid, text).ifPresent(found -> {
            Boolean first = transaction.execute(status -> notes.findLocked(notesId)
                    // The candidate may have erased everything meanwhile.
                    .filter(now -> now.getStatus() != Status.ERASED).map(now -> {
                        boolean none = now.getDraft() == null;
                        now.setDraft(stored(found, said));
                        now.setDraftPending(false);
                        return none;
                    }).orElse(false));
            if (Boolean.TRUE.equals(first)) {
                notifier.notify(List.of(asked.getRequestedBy()), "CALL_NOTES", "Les notes de l'entretien sont prêtes à relire"
                        + (asked.getJobTitle() == null ? "" : " pour « " + asked.getJobTitle() + " »"),
                        "/recruiter/interview-notes/" + asked.getApplicationId() + "?round=" + asked.getRound());
            }
        });
    }

    private Draft stored(AiCallNotesClient.Draft draft, List<CallPassage> said) {
        return new Draft(
                draft.points().stream().map(point -> new Point(point.question(), point.summary(), quote(point.quote(), said))).toList(),
                draft.criteria().stream().map(criterion -> new CriterionEvidence(criterion.key(), criterion.label(), quotes(criterion.evidence(), said))).toList(),
                quotes(draft.asked(), said), draft.leftOut(), draft.engine(), clock.instant(), said.size());
    }

    private static List<Quote> quotes(List<AiCallNotesClient.Quote> quotes, List<CallPassage> said) {
        return quotes.stream().map(quote -> quote(quote, said)).toList();
    }

    private static Quote quote(AiCallNotesClient.Quote quote, List<CallPassage> said) {
        return new Quote(quote.text(), said.get(quote.passage()).getId());
    }
}
