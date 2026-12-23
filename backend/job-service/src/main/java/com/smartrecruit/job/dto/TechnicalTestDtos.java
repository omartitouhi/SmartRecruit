package com.smartrecruit.job.dto;

import com.smartrecruit.job.model.TechnicalTest;
import com.smartrecruit.job.security.RawText;
import com.fasterxml.jackson.annotation.JsonIgnore;
import jakarta.validation.Valid;
import jakarta.validation.constraints.AssertTrue;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/** Bodies of the technical test endpoints (BE-JOB-11). */
public final class TechnicalTestDtos {

    private TechnicalTestDtos() {
    }

    /** Test as written by the hiring team, right answers included. */
    public record TestDefinition(
            @NotNull(message = "La durée est obligatoire")
            @Min(value = 1, message = "La durée va de 1 à 180 minutes") @Max(value = 180, message = "La durée va de 1 à 180 minutes")
            Integer durationMinutes,

            @NotNull(message = "La note minimale est obligatoire")
            @Min(value = 0, message = "La note minimale va de 0 à 100") @Max(value = 100, message = "La note minimale va de 0 à 100")
            Integer passScore,

            @Size(max = 100, message = "La compétence ne doit pas dépasser 100 caractères") String skill,

            @NotNull(message = "Ajoutez au moins une question")
            @Size(min = 1, max = 30, message = "Entre 1 et 30 questions")
            List<@NotNull(message = "Une question ne peut pas être vide") @Valid QuestionDefinition> questions) {

        public static TestDefinition from(TechnicalTest test) {
            return new TestDefinition(test.getDurationMinutes(), test.getPassScore(), test.getSkill(),
                    test.getQuestions().stream().map(q -> new QuestionDefinition(q.text(), q.options(), q.correct())).toList());
        }
    }

    /** The texts may hold code, angle brackets included. */
    public record QuestionDefinition(
            @RawText
            @NotBlank(message = "La question est obligatoire")
            @Size(max = 500, message = "Une question ne doit pas dépasser 500 caractères") String text,

            @RawText
            @NotNull(message = "Proposez au moins 2 réponses") @Size(min = 2, max = 6, message = "Entre 2 et 6 réponses par question")
            List<@NotBlank(message = "Une réponse ne peut pas être vide")
                    @Size(max = 200, message = "Une réponse ne doit pas dépasser 200 caractères") String> options,

            @NotNull(message = "Indiquez la bonne réponse") Integer correct) {

        @JsonIgnore
        @AssertTrue(message = "La bonne réponse doit être l'une des réponses proposées")
        public boolean isCorrectAnOption() {
            return correct == null || options == null || correct >= 0 && correct < options.size();
        }
    }

    public enum TestState {
        NOT_STARTED, IN_PROGRESS, SUBMITTED, EXPIRED
    }

    /** What a candidate knows of a test before and after taking it; {@code score} null until submitted. */
    public record MyTest(UUID jobId, int durationMinutes, int questionCount, int passScore, TestState state,
                         Instant expiresAt, Integer score) {
    }

    /** A running attempt: the questions without their right answer. */
    public record RunningTest(UUID jobId, Instant expiresAt, List<OpenQuestion> questions) {
    }

    public record OpenQuestion(UUID id, String text, List<String> options) {
    }

    /** Index of the chosen option by question id; a question left out counts as wrong. */
    public record TestAnswers(@NotNull(message = "Les réponses sont obligatoires") Map<UUID, Integer> answers) {
    }

    /** Result shown to the hiring team; {@code score} null when the time ran out without an answer. */
    public record TestResult(UUID candidateId, TestState state, Integer score, boolean passed, Instant submittedAt) {
    }
}
