package com.smartrecruit.user.campaign;

import com.smartrecruit.user.campaign.CampaignRecipient.Reply;
import com.smartrecruit.user.dto.CandidateSearchResult;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import java.time.Instant;
import java.util.UUID;

/** Messages to the talent pool (BE-CAMP-01, BE-CAMP-02). */
public final class CampaignDtos {

    private CampaignDtos() {
    }

    /** @param tag only the candidates with this tag; the whole list without it */
    public record CampaignRequest(
            @NotNull(message = "Choisissez une liste") UUID listId,
            @Size(max = 40, message = "40 caractères au plus par tag") String tag,
            UUID jobId,
            @NotBlank(message = "L'objet est obligatoire") @Size(max = 120, message = "120 caractères au plus") String subject,
            @NotBlank(message = "Le message est obligatoire") @Size(max = 2000, message = "2 000 caractères au plus") String message) {
    }

    public record CampaignResponse(UUID id, String listName, String tag, UUID jobId, String subject, String message, Instant sentAt,
                                   long recipients, long read, long interested, long declined) {
    }

    /** @param skipped candidates left out: the company already wrote to them in the last seven days */
    public record SentResponse(CampaignResponse campaign, int skipped) {
    }

    /** @param candidate null when the company may no longer find this candidate */
    public record RecipientResponse(UUID id, CandidateSearchResult candidate, Instant readAt, Reply reply, String replyText,
                                    Instant repliedAt) {
    }

    /** The message as its candidate reads it. */
    public record ReceivedMessage(UUID id, UUID companyId, String company, String subject, String message, UUID jobId, Instant sentAt,
                                  Instant readAt, Reply reply, String replyText, Instant repliedAt) {
    }

    public record ReplyRequest(
            @NotNull(message = "Choisissez une réponse") Reply reply,
            @Size(max = 1000, message = "1 000 caractères au plus") String text) {
    }
}
