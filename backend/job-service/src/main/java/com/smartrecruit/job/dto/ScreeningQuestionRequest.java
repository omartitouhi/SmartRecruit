package com.smartrecruit.job.dto;

import com.fasterxml.jackson.annotation.JsonIgnore;
import com.smartrecruit.job.model.ScreeningQuestion;
import com.smartrecruit.job.model.ScreeningQuestion.Type;
import jakarta.validation.constraints.AssertTrue;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import java.util.List;
import java.util.UUID;

/**
 * One element of {@code screeningQuestions} in a create or patch body (BE-JOB-09). {@code id} is the one of the
 * question being edited, absent for a new one.
 */
public record ScreeningQuestionRequest(
        UUID id,

        @NotBlank(message = "La question est obligatoire")
        @Size(max = 300, message = "Une question ne doit pas dépasser 300 caractères")
        String text,

        @NotNull(message = "Le type de la question est obligatoire")
        Type type,

        @Size(max = 10, message = "10 choix au plus")
        List<@NotBlank(message = "Un choix ne peut pas être vide")
                @Size(max = 150, message = "Un choix ne doit pas dépasser 150 caractères") String> options,

        Boolean required,

        String expectedAnswer) {

    public ScreeningQuestionRequest {
        text = text == null ? null : text.strip();
        options = options == null || type != Type.CHOICE ? List.of() : Labels.clean(options);
        expectedAnswer = expectedAnswer == null || expectedAnswer.isBlank() ? null : expectedAnswer.strip();
    }

    @JsonIgnore
    @AssertTrue(message = "Une question à choix propose au moins 2 réponses")
    public boolean isWithChoices() {
        return type != Type.CHOICE || options.size() >= 2;
    }

    @JsonIgnore
    @AssertTrue(message = "La réponse attendue doit être l'une des réponses proposées ; une question libre n'en a pas")
    public boolean isExpectedAnswerPossible() {
        return expectedAnswer == null || type == null || switch (type) {
            case YES_NO -> expectedAnswer.equals("YES") || expectedAnswer.equals("NO");
            case CHOICE -> options.contains(expectedAnswer);
            case TEXT -> false;
        };
    }

    /** @return the questions to store, in order; required unless told otherwise */
    public static List<ScreeningQuestion> toQuestions(List<ScreeningQuestionRequest> requests) {
        return requests == null ? List.of() : requests.stream()
                .map(q -> new ScreeningQuestion(q.id() == null ? UUID.randomUUID() : q.id(), q.text(), q.type(),
                        q.options(), !Boolean.FALSE.equals(q.required()), q.expectedAnswer()))
                .toList();
    }
}
