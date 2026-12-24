package com.smartrecruit.user.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

/** Talent pool of a company (BE-COMP-07). */
public final class TalentPoolDtos {

    private TalentPoolDtos() {
    }

    public record ListRequest(
            @NotBlank(message = "Le nom est obligatoire") @Size(max = 80, message = "80 caractères au plus") String name) {
    }

    public record EntryRequest(
            @NotNull(message = "Indiquez les tags, même vides") @Size(max = 10, message = "10 tags au plus")
            List<@NotBlank(message = "Un tag ne peut pas être vide") @Size(max = 40, message = "40 caractères au plus par tag") String> tags) {
    }

    /** {@code tags}: every tag used in the list, to filter it. */
    public record TalentListResponse(UUID id, String name, long candidates, List<String> tags) {
    }

    public record TalentResponse(CandidateSearchResult candidate, List<String> tags, Instant addedAt) {
    }

    /** For the personal data export: the company is named, its tags are its own notes. */
    public record MembershipExport(String company, Instant addedAt) {
    }
}
