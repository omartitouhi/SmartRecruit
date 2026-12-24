package com.smartrecruit.application.dto;

import com.smartrecruit.application.model.ApplicationMessage;
import com.smartrecruit.application.model.MessageTemplate;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

/** Bodies of the message thread (BE-MSG-01) and of the message templates (BE-COMP-04). */
public final class MessageDtos {

    private MessageDtos() {
    }

    public record MessageRequest(
            @NotBlank(message = "Écrivez un message")
            @Size(max = 2000, message = "Un message ne doit pas dépasser 2000 caractères") String content) {
    }

    /** {@code senderId} is null for the candidate when a recruiter wrote: they only see « the company ». */
    public record MessageResponse(UUID id, UUID senderId, boolean fromCandidate, String content, Instant sentAt) {

        public static MessageResponse of(ApplicationMessage message, boolean candidateView) {
            return new MessageResponse(message.getId(),
                    candidateView && !message.isFromCandidate() ? null : message.getSenderId(),
                    message.isFromCandidate(), message.getContent(), message.getSentAt());
        }
    }

    /** {@code open}: false once the application is withdrawn or rejected, the thread is then read-only. */
    public record ThreadResponse(boolean open, List<MessageResponse> messages) {
    }

    public record TemplateRequest(
            @NotBlank(message = "Le nom du modèle est obligatoire")
            @Size(max = 100, message = "Le nom ne doit pas dépasser 100 caractères") String name,
            @NotBlank(message = "Le texte du modèle est obligatoire")
            @Size(max = 2000, message = "Le texte ne doit pas dépasser 2000 caractères") String content) {
    }

    public record TemplateResponse(UUID id, String name, String content, Instant updatedAt) {

        public static TemplateResponse from(MessageTemplate template) {
            return new TemplateResponse(template.getId(), template.getName(), template.getContent(), template.getUpdatedAt());
        }
    }
}
