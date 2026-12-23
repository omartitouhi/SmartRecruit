package com.smartrecruit.dashboard.dto;

import com.smartrecruit.dashboard.model.FaqArticle;
import com.smartrecruit.dashboard.model.SupportRequest;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import java.time.Instant;
import java.util.UUID;

/** Bodies of the help centre (BE-SUP-01). */
public final class SupportDtos {

    private SupportDtos() {
    }

    public enum Status { OPEN, IN_PROGRESS, RESOLVED }

    public record ArticleRequest(@NotBlank(message = "La question est obligatoire") @Size(max = 200) String question,
                                 @NotBlank(message = "La réponse est obligatoire") @Size(max = 5000) String answer) {
    }

    public record Article(UUID id, String question, String answer, Instant updatedAt) {
        public static Article from(FaqArticle a) {
            return new Article(a.getId(), a.getQuestion(), a.getAnswer(), a.getUpdatedAt());
        }
    }

    public record NewRequest(@NotBlank(message = "Le sujet est obligatoire") @Size(max = 150) String subject,
                             @NotBlank(message = "Le message est obligatoire") @Size(max = 3000) String message) {
    }

    /** {@code reply}: null or blank leaves the previous answer. */
    public record Handling(@NotNull(message = "Le statut est obligatoire") Status status, @Size(max = 3000) String reply) {
    }

    public record Request(UUID id, UUID authorId, String authorRole, String subject, String message, String status,
                          String reply, Instant createdAt, Instant repliedAt) {
        public static Request from(SupportRequest r) {
            return new Request(r.getId(), r.getAuthorId(), r.getAuthorRole(), r.getSubject(), r.getMessage(), r.getStatus(),
                    r.getReply(), r.getCreatedAt(), r.getRepliedAt());
        }
    }
}
