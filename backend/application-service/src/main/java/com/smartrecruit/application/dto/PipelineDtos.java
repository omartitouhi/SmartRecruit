package com.smartrecruit.application.dto;

import com.smartrecruit.application.model.ApplicationStatus;
import com.smartrecruit.application.model.Pipeline;
import com.smartrecruit.application.model.PipelineRule;
import com.smartrecruit.application.model.PipelineStage;
import com.smartrecruit.application.model.RejectionReason;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import java.util.List;
import java.util.UUID;

/** Bodies of the pipeline endpoints (BE-PIPE-01 to 04), {@code API_CONTRACTS.md} §7.14. */
public final class PipelineDtos {

    private PipelineDtos() {
    }

    /**
     * @param id    the id of a stage of the current pipeline to keep it, with its candidates; null or any other value for a
     *              new stage, which then gets its own id
     */
    public record StageRequest(
            UUID id,
            @NotBlank(message = "Donnez un nom à chaque étape")
            @Size(max = 60, message = "Le nom d'une étape ne doit pas dépasser 60 caractères") String name,
            @NotNull(message = "phase est obligatoire (IN_REVIEW ou INTERVIEW)") ApplicationStatus phase,
            @Size(max = 8, message = "Une grille a 8 critères au plus")
            List<@NotBlank(message = "Un critère ne peut pas être vide")
            @Size(max = 60, message = "Un critère ne doit pas dépasser 60 caractères") String> criteria,
            @Size(max = 10, message = "Une étape a 10 intervenants au plus") List<@NotNull UUID> interviewers) {
    }

    /** @param targetStage position of the target in {@link PipelineRequest#stages()}, from 0: a new stage has no id yet */
    public record RuleRequest(
            @NotNull(message = "trigger est obligatoire") PipelineRule.Trigger trigger,
            @NotNull(message = "targetStage est obligatoire") Integer targetStage,
            @Size(max = 2000, message = "Le message ne doit pas dépasser 2000 caractères") String message) {
    }

    public record PipelineRequest(
            @NotEmpty(message = "Un pipeline a au moins une étape")
            @Size(max = 10, message = "Un pipeline a 10 étapes au plus") List<@Valid @NotNull StageRequest> stages,
            @Size(max = 2, message = "Une règle au plus par déclencheur") List<@Valid @NotNull RuleRequest> rules) {
    }

    /** @param source where the stages come from: JOB, COMPANY or STANDARD */
    public record PipelineResponse(UUID companyId, UUID jobId, String source, List<PipelineStage> stages,
                                   List<PipelineRule> rules) {

        public static PipelineResponse of(Pipeline pipeline) {
            String source = pipeline.getJobId() != null ? "JOB" : pipeline.getUpdatedAt() != null ? "COMPANY" : "STANDARD";
            return new PipelineResponse(pipeline.getCompanyId(), pipeline.getJobId(), source, pipeline.getStages(),
                    pipeline.getRules());
        }
    }

    /** Either {@code stageId} or {@code status}, as for one application; {@code {prenom}} and {@code {offre}} are replaced in {@code message}. */
    public record BulkMoveRequest(
            @NotEmpty(message = "Sélectionnez au moins une candidature")
            @Size(max = 100, message = "100 candidatures au plus à la fois") List<@NotNull UUID> applicationIds,
            ApplicationStatus status,
            UUID stageId,
            @Size(max = 2000, message = "Le message ne doit pas dépasser 2000 caractères") String message,
            RejectionReason rejectionReason) {
    }

    public record BulkFailure(UUID applicationId, String error) {
    }

    /** Each application succeeds or fails by itself. */
    public record BulkMoveResponse(List<ApplicationResponse> updated, List<BulkFailure> failed) {
    }

    /** Sent by job-service when a candidate passed the technical test of an offer. */
    public record TestPassed(@NotNull UUID candidateId, @NotNull UUID jobId) {
    }
}
