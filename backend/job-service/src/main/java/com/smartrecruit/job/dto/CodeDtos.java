package com.smartrecruit.job.dto;

import com.fasterxml.jackson.annotation.JsonIgnore;
import com.smartrecruit.job.client.CodeRunnerClient;
import com.smartrecruit.job.model.CodeLanguage;
import com.smartrecruit.job.model.CodeSubmission;
import com.smartrecruit.job.model.CodingExercise;
import com.smartrecruit.job.security.RawText;
import jakarta.validation.Valid;
import jakarta.validation.constraints.AssertTrue;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import java.util.List;
import java.util.Map;
import java.util.UUID;

/** Bodies of the coding exercises (BE-CODE-02). Every text may hold code: clients display it as text. */
public final class CodeDtos {

    public static final int CODE_MAX = 50_000;
    static final int CASE_MAX = 20_000;
    static final int VISIBLE_MAX = 5;

    private CodeDtos() {
    }

    /** Exercise as written by the hiring team, hidden cases included. */
    public record ExerciseDefinition(
            @RawText @NotBlank(message = "Le titre est obligatoire")
            @Size(max = 150, message = "Le titre ne doit pas dépasser 150 caractères") String title,

            @RawText @NotBlank(message = "L'énoncé est obligatoire")
            @Size(max = 5000, message = "L'énoncé ne doit pas dépasser 5000 caractères") String statement,

            @NotNull(message = "Les points sont obligatoires")
            @Min(value = 1, message = "Un exercice vaut de 1 à 20 points") @Max(value = 20, message = "Un exercice vaut de 1 à 20 points")
            Integer points,

            @NotEmpty(message = "Choisissez au moins un langage") List<@NotNull CodeLanguage> languages,

            @RawText Map<CodeLanguage, @Size(max = CODE_MAX, message = "Le code de départ est trop long") String> starters,

            @NotNull(message = "Ajoutez au moins un cas de test") @Size(min = 1, max = 20, message = "Entre 1 et 20 cas de test")
            List<@NotNull(message = "Un cas de test ne peut pas être vide") @Valid CaseDefinition> cases) {

        public static ExerciseDefinition from(CodingExercise e) {
            return new ExerciseDefinition(e.title(), e.statement(), e.points(), e.languages(), e.starters(),
                    e.cases().stream().map(c -> new CaseDefinition(c.input(), c.expected(), c.hidden())).toList());
        }

        public CodingExercise toModel() {
            List<CodeLanguage> chosen = languages.stream().distinct().toList();
            Map<CodeLanguage, String> kept = starters == null ? Map.of() : starters.entrySet().stream()
                    .filter(s -> chosen.contains(s.getKey()) && s.getValue() != null && !s.getValue().isBlank())
                    .collect(java.util.stream.Collectors.toMap(Map.Entry::getKey, Map.Entry::getValue));
            return new CodingExercise(UUID.randomUUID(), title.strip(), statement.strip(), points, chosen, kept,
                    cases.stream().map(c -> new CodingExercise.Case(c.input() == null ? "" : c.input(), c.expected(), c.hidden())).toList());
        }

        @JsonIgnore
        @AssertTrue(message = "Ajoutez au moins un cas caché : eux seuls comptent dans la note")
        public boolean isGradable() {
            return cases == null || cases.stream().anyMatch(c -> c != null && c.hidden());
        }

        @JsonIgnore
        @AssertTrue(message = "5 exemples visibles au plus")
        public boolean isTriable() {
            return cases == null || cases.stream().filter(c -> c != null && !c.hidden()).count() <= VISIBLE_MAX;
        }
    }

    public record CaseDefinition(
            @RawText @Size(max = CASE_MAX, message = "Une entrée ne doit pas dépasser 20 000 caractères") String input,

            @RawText @NotNull(message = "Le résultat attendu est obligatoire")
            @Size(max = CASE_MAX, message = "Un résultat ne doit pas dépasser 20 000 caractères") String expected,

            boolean hidden) {
    }

    /** What a candidate receives: the visible cases only. */
    public record OpenExercise(UUID id, String title, String statement, int points, List<CodeLanguage> languages,
                               Map<CodeLanguage, String> starters, List<Example> examples, int hiddenCount) {

        public static OpenExercise from(CodingExercise e) {
            return new OpenExercise(e.id(), e.title(), e.statement(), e.points(), e.languages(), e.starters(),
                    e.visibleCases().stream().map(c -> new Example(c.input(), c.expected())).toList(), e.hiddenCases().size());
        }
    }

    public record Example(String input, String expected) {
    }

    public record CodeAnswer(
            @NotNull(message = "L'exercice est obligatoire") UUID exerciseId,
            @NotNull(message = "Choisissez un langage") CodeLanguage language,
            @RawText @NotNull(message = "Le code est obligatoire")
            @Size(max = CODE_MAX, message = "Le code ne doit pas dépasser 50 000 caractères") String code) {
    }

    /** {@code input} null: the visible examples; otherwise the candidate's own input, with nothing to compare to. */
    public record RunRequest(@NotNull @Valid CodeAnswer answer,
                             @RawText @Size(max = CASE_MAX, message = "Une entrée ne doit pas dépasser 20 000 caractères") String input) {
    }

    /** Free run by the hiring team, to check its own solution. */
    public record TryRequest(
            @NotNull(message = "Choisissez un langage") CodeLanguage language,
            @RawText @NotNull(message = "Le code est obligatoire")
            @Size(max = CODE_MAX, message = "Le code ne doit pas dépasser 50 000 caractères") String code,
            @RawText @NotEmpty(message = "Ajoutez au moins une entrée") @Size(max = 20, message = "20 entrées au plus")
            List<@NotNull @Size(max = CASE_MAX, message = "Une entrée ne doit pas dépasser 20 000 caractères") String> inputs) {
    }

    /** {@code passed} null when there is nothing to compare to. */
    public record RunOutcome(CodeRunnerClient.Status status, String stdout, String stderr, int durationMs, Boolean passed) {
    }

    /** Work handed in, for the hiring team. */
    public record ReviewedExercise(UUID exerciseId, String title, int points, CodeLanguage language, String code,
                                   List<ReviewedCase> cases) {
    }

    public record ReviewedCase(String input, String expected, CodeSubmission.Verdict verdict, String output, int durationMs) {
    }
}
