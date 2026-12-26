package com.smartrecruit.application.callnotes;

import com.smartrecruit.application.callnotes.CallNotes.Draft;
import com.smartrecruit.application.callnotes.CallNotes.Point;
import com.smartrecruit.application.callnotes.CallNotes.Status;
import jakarta.validation.constraints.NotNull;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

/** Bodies of the notes of a live interview (BE-NOTES-01 to 04), docs/API_CONTRACTS.md §7.28. */
public final class CallNotesDtos {

    private CallNotesDtos() {
    }

    /**
     * What the room shows to both sides.
     *
     * @param available     false without the transcription installed: nobody is asked anything
     * @param status        null when the company never asked
     * @param agreedAt      null until the candidate agreed, even once
     * @param rounds        rounds of interviews something was noted in
     * @param retentionDays how long the text is kept
     */
    public record CallNotesState(boolean available, Status status, Instant agreedAt, List<Integer> rounds, int retentionDays) {
    }

    public record ConsentRequest(@NotNull(message = "Indiquez si vous acceptez") Boolean agreed) {
    }

    public record SpokenPassage(UUID id, boolean candidate, String text, Instant saidAt) {

        static SpokenPassage from(CallPassage passage) {
            return new SpokenPassage(passage.getId(), passage.isCandidate(), passage.getText(), passage.getSaidAt());
        }
    }

    /**
     * @param current  the round the application is in: it can still be evaluated
     * @param outdated more was said since the draft was made
     */
    public record TeamNotes(UUID applicationId, int round, boolean current, UUID jobId, UUID candidateId, String jobTitle, Status status, Instant agreedAt,
                            Instant deleteAfter, List<SpokenPassage> passages, Draft draft, boolean draftPending, boolean outdated) {

        static TeamNotes from(CallNotes notes, boolean current, List<CallPassage> passages) {
            Draft draft = notes.getDraft();
            return new TeamNotes(notes.getApplicationId(), notes.getRound(), current, notes.getJobId(), notes.getCandidateId(), notes.getJobTitle(),
                    notes.getStatus(), notes.getAgreedAt(), notes.getDeleteAfter(), passages.stream().map(SpokenPassage::from).toList(),
                    draft, notes.isDraftPending(), draft != null && draft.passages() < passages.size());
        }
    }

    /** What was said and its summary; neither the criteria of the company nor its evaluation. */
    public record MyNotes(UUID applicationId, int round, String jobTitle, Status status, Instant agreedAt, Instant deleteAfter,
                          List<SpokenPassage> passages, List<Point> points) {

        static MyNotes from(CallNotes notes, List<CallPassage> passages) {
            return new MyNotes(notes.getApplicationId(), notes.getRound(), notes.getJobTitle(), notes.getStatus(), notes.getAgreedAt(),
                    notes.getDeleteAfter(), passages.stream().map(SpokenPassage::from).toList(),
                    notes.getDraft() == null ? List.of() : notes.getDraft().points());
        }
    }
}
