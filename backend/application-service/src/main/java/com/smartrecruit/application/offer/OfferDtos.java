package com.smartrecruit.application.offer;

import com.smartrecruit.application.offer.OfferLetter.Sent;
import jakarta.validation.Valid;
import jakarta.validation.constraints.AssertTrue;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

/** Bodies of the endpoints of the offer letters and of the arrivals. */
public final class OfferDtos {

    private OfferDtos() {
    }

    public record TemplateRequest(
            @NotBlank(message = "Le nom est obligatoire") @Size(max = 100, message = "100 caractères au plus") String name,
            @NotBlank(message = "La lettre est obligatoire") @Size(max = 20000, message = "20000 caractères au plus") String content) {
    }

    public record TemplateResponse(UUID id, String name, String content, Instant updatedAt) {

        static TemplateResponse from(OfferTemplate template) {
            return new TemplateResponse(template.getId(), template.getName(), template.getContent(), template.getUpdatedAt());
        }
    }

    public record LetterRequest(
            @NotNull(message = "Les conditions sont obligatoires") @Valid OfferTerms terms,
            @NotBlank(message = "La lettre est obligatoire") @Size(max = 20000, message = "20000 caractères au plus") String content) {
    }

    public record CreateRequest(@NotNull(message = "La candidature est obligatoire") UUID applicationId,
                                @NotNull(message = "Les conditions sont obligatoires") @Valid OfferTerms terms,
                                @NotBlank(message = "La lettre est obligatoire")
                                @Size(max = 20000, message = "20000 caractères au plus") String content) {
    }

    /** @param revision the one the person read: 409 when the letter changed since */
    public record RevisionRequest(@NotNull(message = "La version est obligatoire") Integer revision) {
    }

    public record ApprovalRequest(@NotNull(message = "La version est obligatoire") Integer revision,
                                  @NotNull(message = "La décision est obligatoire") Boolean approved,
                                  @Size(max = 2000, message = "2000 caractères au plus") String message) {

        @AssertTrue(message = "Dites ce qui est à corriger")
        boolean isMessageGiven() {
            return !Boolean.FALSE.equals(approved) || message != null && !message.isBlank();
        }
    }

    public record MessageRequest(@NotBlank(message = "Le message est obligatoire")
                                 @Size(max = 2000, message = "2000 caractères au plus") String message) {
    }

    public record RefusalRequest(@Size(max = 2000, message = "2000 caractères au plus") String message) {
    }

    public record NegotiationRequest(@NotNull(message = "La version est obligatoire") Integer revision,
                                     @NotBlank(message = "Expliquez votre demande")
                                     @Size(max = 2000, message = "2000 caractères au plus") String message,
                                     @Min(value = 1, message = "Le salaire doit être positif")
                                     @Max(value = 1_000_000, message = "Le salaire est trop élevé") Integer salary,
                                     LocalDate startDate) {
    }

    public record SignatureRequest(@NotNull(message = "La version est obligatoire") Integer revision,
                                   @NotBlank(message = "Saisissez votre nom complet")
                                   @Size(min = 3, max = 150, message = "De 3 à 150 caractères") String fullName,
                                   @NotNull(message = "Confirmez que vous signez")
                                   @AssertTrue(message = "Confirmez que vous signez") Boolean consent) {
    }

    public record TeamLetter(UUID id, UUID applicationId, UUID jobId, UUID candidateId, OfferLetter.Status status, boolean expired,
                             int revision, OfferTerms terms, String content, Sent sent, List<OfferEvent> history, UUID createdBy,
                             Instant createdAt, Instant updatedAt, Instant signedAt, String signerName, String documentHash) {

        static TeamLetter from(OfferLetter letter, LocalDate today) {
            return new TeamLetter(letter.getId(), letter.getApplicationId(), letter.getJobId(), letter.getCandidateId(),
                    letter.getStatus(), letter.expired(today), letter.getRevision(), letter.getTerms(), letter.getContent(),
                    letter.getSent(), letter.getHistory(), letter.getCreatedBy(), letter.getCreatedAt(), letter.getUpdatedAt(),
                    letter.getSignedAt(), letter.getSignerName(), letter.getDocumentHash());
        }
    }

    /**
     * What the candidate follows: the letter as it was sent, never the one being written, nor who wrote what.
     *
     * @param status REVISING while the company prepares another version: the last one can no longer be accepted
     */
    public record MyLetter(UUID id, UUID applicationId, UUID jobId, String status, boolean expired, int revision, OfferTerms terms,
                           String text, Instant sentAt, String companyName, String signatory, List<OfferEvent> history,
                           Instant signedAt, String signerName, String documentHash) {

        static MyLetter from(OfferLetter letter, LocalDate today) {
            Sent sent = letter.getSent();
            boolean revising = letter.getStatus() == OfferLetter.Status.DRAFT
                    || letter.getStatus() == OfferLetter.Status.PENDING_APPROVAL;
            return new MyLetter(letter.getId(), letter.getApplicationId(), letter.getJobId(),
                    revising ? "REVISING" : letter.getStatus().name(), letter.expired(today), sent.revision(), sent.terms(), sent.text(),
                    sent.at(), sent.companyName(), sent.signatory(),
                    letter.getHistory().stream().filter(event -> !event.type().internal)
                            .map(event -> new OfferEvent(event.type(), event.at(), null, event.revision(), event.message(),
                                    event.salary(), event.startDate())).toList(),
                    letter.getSignedAt(), letter.getSignerName(), letter.getDocumentHash());
        }
    }

    public record ChecklistRequest(@NotNull(message = "La liste est obligatoire")
                                   @Size(max = 40, message = "40 éléments au plus") List<OnboardingTemplate.@Valid @NotNull Item> items) {
    }

    public record ItemRequest(
            @NotNull(message = "Le type est obligatoire") OnboardingItem.Kind kind,
            @NotBlank(message = "Le titre est obligatoire") @Size(max = 150, message = "150 caractères au plus") String title,
            @Size(max = 1000, message = "1000 caractères au plus") String description,
            boolean forCandidate, UUID assigneeId,
            @NotNull(message = "La date est obligatoire") LocalDate dueOn) {
    }

    public record DoneRequest(@NotNull(message = "L'état est obligatoire") Boolean done) {
    }

    public record DocumentReviewRequest(@NotNull(message = "La décision est obligatoire") Boolean accepted,
                                        @Size(max = 500, message = "500 caractères au plus") String comment) {

        @AssertTrue(message = "Dites pourquoi le document est à renvoyer")
        boolean isCommentGiven() {
            return !Boolean.FALSE.equals(accepted) || comment != null && !comment.isBlank();
        }
    }

    /** @param assigneeId null for the candidate; hidden from them when it is someone of the team */
    public record ItemResponse(UUID id, OnboardingItem.Kind kind, String title, String description, boolean forCandidate,
                               UUID assigneeId, LocalDate dueOn, OnboardingItem.Status status, String comment, String fileName,
                               Integer fileSize, Instant completedAt) {

        static ItemResponse from(OnboardingItem item) {
            return new ItemResponse(item.getId(), item.getKind(), item.getTitle(), item.getDescription(), item.getAssigneeId() == null,
                    item.getAssigneeId(), item.getDueOn(), item.getStatus(), item.getComment(), item.getFileName(), item.getFileSize(),
                    item.getCompletedAt());
        }
    }

    /** @param canReadDocuments false for a colleague who is neither in charge of the arrival nor an owner */
    public record OnboardingResponse(UUID id, UUID applicationId, UUID jobId, UUID candidateId, UUID responsibleId, String jobTitle,
                                     LocalDate startDate, boolean canReadDocuments, List<ItemResponse> items) {
    }
}
