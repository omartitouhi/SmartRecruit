package com.smartrecruit.application.aiinterview;

import com.smartrecruit.application.aiinterview.AiInterview.Exchange;
import com.smartrecruit.application.aiinterview.AiInterview.Mode;
import com.smartrecruit.application.aiinterview.AiInterview.Notes;
import com.smartrecruit.application.aiinterview.AiInterview.Review;
import com.smartrecruit.application.aiinterview.AiInterview.Status;
import com.smartrecruit.application.aiinterview.AiInterviewSetup.Question;
import com.smartrecruit.application.dto.PipelineDtos.BulkFailure;
import com.smartrecruit.application.model.Application;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/** Bodies of the endpoints of the first interview led by the AI. */
public final class AiInterviewDtos {

    static final int ANSWER_MAX = 3000;

    private AiInterviewDtos() {
    }

    // ---- Company ----

    public record QuestionRequest(
            @NotBlank(message = "Le critère est obligatoire") @Size(max = 60, message = "60 caractères au plus") String criterion,
            @NotBlank(message = "La question est obligatoire") @Size(max = 500, message = "500 caractères au plus") String text) {
    }

    public record SetupRequest(
            boolean enabled, boolean autoInvite,
            @NotNull(message = "Les questions sont obligatoires") @Size(min = 1, max = 8, message = "1 à 8 questions")
            List<@NotNull(message = "Question manquante") @Valid QuestionRequest> questions,
            @Min(value = 0, message = "0 à 2 relances") @Max(value = 2, message = "0 à 2 relances") int followUps,
            @Min(value = 2, message = "2 à 30 jours") @Max(value = 30, message = "2 à 30 jours") int daysToAnswer,
            @Min(value = 30, message = "30 à 365 jours") @Max(value = 365, message = "30 à 365 jours") int retentionDays) {
    }

    /** @param saved false for the questions proposed until the company saves its own */
    public record SetupResponse(UUID jobId, boolean saved, boolean enabled, boolean autoInvite, List<Question> questions, int followUps,
                                int daysToAnswer, int retentionDays) {

        static SetupResponse from(AiInterviewSetup setup) {
            return new SetupResponse(setup.getJobId(), setup.getUpdatedAt() != null, setup.isEnabled(), setup.isAutoInvite(),
                    setup.getQuestions(), setup.getFollowUps(), setup.getDaysToAnswer(), setup.getRetentionDays());
        }
    }

    /** What anyone reads on the offer before applying: that there is such an interview, not its questions. */
    public record Announcement(boolean enabled, int questions, int daysToAnswer, int retentionDays) {
    }

    public record InvitationRequest(
            @NotEmpty(message = "Choisissez au moins une candidature") @Size(max = 100, message = "100 candidatures au plus")
            List<@NotNull(message = "Candidature manquante") UUID> applicationIds) {
    }

    public record InvitationResult(List<TeamSummary> invited, List<BulkFailure> failed) {
    }

    public record TeamSummary(UUID applicationId, Status status, Mode mode, boolean expired, Instant expiresAt, Instant completedAt,
                              boolean reviewed) {

        static TeamSummary from(AiInterview interview, Instant now) {
            return new TeamSummary(interview.getApplicationId(), interview.getStatus(), interview.getMode(), interview.expired(now),
                    interview.getExpiresAt(), interview.getCompletedAt(), interview.getReview() != null);
        }
    }

    /** @param recorded whether the team may listen to it: never while the identity is hidden (BE-APP-09), a voice says a lot */
    public record TeamExchange(int question, String text, boolean followUp, String answer, boolean recorded) {
    }

    /**
     * The answers only come once the interview is over.
     *
     * @param notesPending the notes of the AI are being prepared
     */
    public record TeamInterview(UUID applicationId, UUID jobId, UUID candidateId, String jobTitle, Status status, Mode mode, boolean expired,
                                boolean anonymous, Instant expiresAt, Instant completedAt, Instant deleteAfter, List<Question> questions,
                                List<TeamExchange> exchanges, Notes notes, boolean notesPending, Review review) {

        static TeamInterview from(AiInterview interview, Application application, Instant now) {
            boolean done = interview.getStatus() == Status.COMPLETED;
            boolean hidden = application.identityHidden();
            return new TeamInterview(interview.getApplicationId(), interview.getJobId(), interview.getCandidateId(), interview.getJobTitle(),
                    interview.getStatus(), interview.getMode(), interview.expired(now), hidden, interview.getExpiresAt(),
                    interview.getCompletedAt(), interview.getDeleteAfter(), interview.getQuestions(),
                    done ? interview.getExchanges().stream().map(exchange -> new TeamExchange(exchange.question(), exchange.text(),
                            exchange.followUp(), exchange.answer(), !hidden && exchange.recordingId() != null)).toList() : List.of(),
                    interview.getNotes(), done && interview.getMode() == Mode.AI && interview.getNotes() == null, interview.getReview());
        }
    }

    public record ReviewRequest(
            @NotNull(message = "Les notes sont obligatoires")
            Map<String, @NotNull(message = "1 à 5") @Min(value = 1, message = "1 à 5") @Max(value = 5, message = "1 à 5") Integer> ratings,
            @Size(max = 2000, message = "2000 caractères au plus") String comment) {
    }

    // ---- Candidate ----

    public record StartRequest(@NotNull(message = "Choisissez comment répondre") Mode mode, boolean consent, boolean voice) {
    }

    /** @param answers one for each question, in their order; empty to pass one */
    public record FormRequest(
            @NotNull(message = "Les réponses sont obligatoires")
            List<@NotNull(message = "Réponse manquante") @Size(max = ANSWER_MAX, message = "3000 caractères au plus") String> answers) {
    }

    /** @param step number of answers already given, to send back with the next one */
    public record Current(int step, int question, String criterion, String text, boolean followUp) {
    }

    public record MyExchange(int step, int question, String text, boolean followUp, String answer, boolean recorded, Instant answeredAt) {
    }

    /**
     * Never the review of the company.
     *
     * @param open      the candidate can still answer
     * @param questions only their number before the start
     * @param form      the questions of the form, once chosen
     */
    public record MyInterview(UUID applicationId, UUID jobId, String jobTitle, Status status, Mode mode, boolean open, boolean expired,
                              boolean anonymous, Instant expiresAt, int questions, int followUps, int retentionDays, boolean voiceConsent,
                              boolean withoutAiOnly, Instant consentAt, Instant completedAt, Instant deleteAfter, Current current,
                              List<Question> form, List<MyExchange> exchanges, Notes notes) {

        static MyInterview from(AiInterview interview, Application application, boolean open, Instant now) {
            boolean running = open && interview.getStatus() == Status.IN_PROGRESS;
            List<Exchange> given = interview.getExchanges();
            Current current = running && interview.getMode() == Mode.AI ? new Current(given.size(), interview.currentQuestion(),
                    interview.getQuestions().get(interview.currentQuestion()).criterion(), interview.currentText(),
                    interview.getPendingFollowUp() != null) : null;
            return new MyInterview(interview.getApplicationId(), interview.getJobId(), interview.getJobTitle(), interview.getStatus(),
                    interview.getMode(), open, interview.expired(now), Boolean.TRUE.equals(application.getAnonymous()),
                    interview.getExpiresAt(), interview.getQuestions().size(), interview.getFollowUps(), interview.getRetentionDays(),
                    interview.isVoiceConsent(), interview.isWithoutAiOnly(), interview.getConsentAt(), interview.getCompletedAt(),
                    interview.getDeleteAfter(), current, running && interview.getMode() == Mode.WITHOUT_AI ? interview.getQuestions() : null,
                    java.util.stream.IntStream.range(0, given.size()).mapToObj(step -> new MyExchange(step, given.get(step).question(),
                            given.get(step).text(), given.get(step).followUp(), given.get(step).answer(),
                            given.get(step).recordingId() != null, given.get(step).answeredAt())).toList(),
                    interview.getNotes());
        }
    }
}
