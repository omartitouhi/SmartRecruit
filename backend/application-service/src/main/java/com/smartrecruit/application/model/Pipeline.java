package com.smartrecruit.application.model;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Index;
import jakarta.persistence.Table;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

/** Stages an application goes through between RECEIVED and the decision (BE-PIPE-01). */
@Entity
@Table(name = "pipelines", indexes = @Index(name = "idx_pipelines_company", columnList = "companyId"))
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class Pipeline {

    /** Fixed ids: applications can stay in these stages when the company starts from them to make its own. */
    private static final List<PipelineStage> STANDARD = List.of(
            new PipelineStage(new UUID(0, 1), "En revue", ApplicationStatus.IN_REVIEW, null, null),
            new PipelineStage(new UUID(0, 2), "Entretien", ApplicationStatus.INTERVIEW, null, null));

    /** The offer it belongs to, or the company for its default pipeline: one of each at most. */
    @Id
    private UUID id;

    @Column(nullable = false)
    private UUID companyId;

    /** Null for the default pipeline of the company. */
    private UUID jobId;

    @JdbcTypeCode(SqlTypes.JSON)
    @Column(nullable = false)
    private List<PipelineStage> stages;

    @JdbcTypeCode(SqlTypes.JSON)
    @Column(nullable = false)
    private List<PipelineRule> rules;

    private UUID updatedBy;

    private Instant updatedAt;

    /** What an offer follows until its company configures something. */
    public static Pipeline standard(UUID companyId) {
        return Pipeline.builder().id(companyId).companyId(companyId).stages(STANDARD).rules(List.of()).build();
    }

    public Optional<PipelineStage> stage(UUID stageId) {
        return stages.stream().filter(stage -> stage.id().equals(stageId)).findFirst();
    }

    public Optional<PipelineStage> firstOf(ApplicationStatus phase) {
        return stages.stream().filter(stage -> stage.phase() == phase).findFirst();
    }

    /** Where the application is; empty before the first stage and once decided. Without a known stage: the first of its status. */
    public Optional<PipelineStage> stageOf(Application application) {
        return stage(application.getStageId()).filter(stage -> stage.phase() == application.getStatus())
                .or(() -> firstOf(application.getStatus()));
    }

    /** -1 before the first stage. */
    public int positionOf(Application application) {
        return stageOf(application).map(stages::indexOf).orElse(-1);
    }
}
