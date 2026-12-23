package com.smartrecruit.application.dto;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import java.util.List;
import java.util.UUID;

/** Body of {@code POST /api/v1/applications}; {@code coverLetter} is optional (EXT-APP-01), blank means none. */
public record ApplyRequest(
        @NotNull(message = "jobId est obligatoire") UUID jobId,
        @Size(max = 5000, message = "La lettre de motivation ne doit pas dépasser 5000 caractères") String coverLetter,
        @Size(max = 5, message = "5 réponses au plus") List<@NotNull @Valid Answer> answers) {

    /** Answer to one screening question of the offer (BE-JOB-09); YES or NO for a yes/no question. */
    public record Answer(@NotNull(message = "questionId est obligatoire") UUID questionId,
                         @Size(max = 1000, message = "Une réponse ne doit pas dépasser 1000 caractères") String answer) {
    }

    public ApplyRequest {
        answers = answers == null ? List.of() : answers;
    }
}
