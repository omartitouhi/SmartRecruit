package com.smartrecruit.application.reference;

import com.smartrecruit.application.reference.JobReference.Again;
import com.smartrecruit.application.reference.JobReference.Answer;
import com.smartrecruit.application.reference.JobReference.Criterion;
import com.smartrecruit.application.reference.JobReference.Relation;
import com.smartrecruit.application.reference.JobReference.Status;
import jakarta.validation.constraints.AssertTrue;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/** Bodies of the reference checks (BE-REF-01 to 03). */
public final class ReferenceDtos {

    /** Goes into an email to someone who has no account: neither line breaks nor links. */
    private static final String PLAIN = "^[^\\r\\n<>:/@]*$";

    private ReferenceDtos() {
    }

    public record AskRequest(@Min(value = 1, message = "Une référence au moins") @Max(value = 3, message = "Trois références au plus") int wanted) {
    }

    public record RefereeRequest(
            @NotBlank(message = "Le nom est obligatoire") @Size(max = 120) @Pattern(regexp = PLAIN, message = "Écrivez un nom simple") String name,
            @NotBlank(message = "L'e-mail est obligatoire") @Email(message = "E-mail invalide") @Size(max = 254) String email,
            @NotNull(message = "Précisez votre relation de travail") Relation relation,
            @NotBlank(message = "L'entreprise est obligatoire") @Size(max = 150) @Pattern(regexp = PLAIN, message = "Écrivez un nom simple") String workedAt,
            @AssertTrue(message = "Votre accord est nécessaire pour contacter cette personne") boolean consent) {
    }

    /** What the candidate follows: never the answers, the referee is told so. */
    public record MyReference(UUID id, String name, String email, Relation relation, String workedAt, Status status, Instant sentAt) {
    }

    public record MyRequest(UUID applicationId, String companyName, int wanted, Instant requestedAt, List<MyReference> references) {
    }

    public record TeamReference(UUID id, String name, String email, Relation relation, String workedAt, Status status, Instant sentAt,
                                Instant answeredAt, Answer answer) {
    }

    /** {@code wanted}: null as long as the company did not ask for references. */
    public record TeamReferences(Integer wanted, Instant requestedAt, List<TeamReference> references) {
    }

    public record TokenRequest(@NotBlank @Size(max = 100) String token) {
    }

    /** What the referee sees. */
    public record Form(String refereeName, String candidateName, String companyName, String jobTitle, Relation relation, String workedAt,
                       Instant expiresAt) {
    }

    public record AnswerRequest(@NotBlank @Size(max = 100) String token,
                                @NotNull Map<@NotNull Criterion, @NotNull @Min(1) @Max(5) Integer> ratings,
                                @Size(max = 2000) String strengths, @Size(max = 2000) String improvements,
                                @NotNull(message = "Dites si vous retravailleriez avec cette personne") Again workAgain) {
    }
}
