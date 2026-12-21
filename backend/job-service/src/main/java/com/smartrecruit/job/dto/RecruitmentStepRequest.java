package com.smartrecruit.job.dto;

import com.smartrecruit.job.model.RecruitmentStage;
import com.smartrecruit.job.model.RecruitmentStep;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

import java.util.List;
import java.util.stream.IntStream;

/**
 * One element of {@code recruitmentSteps} in a create or patch body (BE-JOB-21):
 * {@code {"name": "Entretien technique", "duration": "1 h", "stage": "INTERVIEW"}}. Without a stage the
 * first step is IN_REVIEW, the last one ACCEPTED and the others INTERVIEW.
 */
public record RecruitmentStepRequest(
        @NotBlank(message = "Le nom de l'étape est obligatoire")
        @Size(max = RecruitmentStep.NAME_MAX, message = "Le nom de l'étape ne doit pas dépasser 80 caractères")
        String name,

        @Size(max = RecruitmentStep.DURATION_MAX, message = "La durée de l'étape ne doit pas dépasser 60 caractères")
        String duration,

        RecruitmentStage stage
) {

    public RecruitmentStepRequest {
        name = name == null ? null : name.strip();
        duration = duration == null || duration.isBlank() ? null : duration.strip();
    }

    /** @return the steps to store, in order and each with its stage; empty for {@code null} */
    public static List<RecruitmentStep> toSteps(List<RecruitmentStepRequest> requests) {
        if (requests == null) {
            return List.of();
        }
        return IntStream.range(0, requests.size()).mapToObj(i -> {
            RecruitmentStepRequest step = requests.get(i);
            return new RecruitmentStep(step.name(), step.duration(),
                    step.stage() != null ? step.stage() : defaultStage(i, requests.size()));
        }).toList();
    }

    private static RecruitmentStage defaultStage(int index, int count) {
        if (index == 0) {
            return RecruitmentStage.IN_REVIEW;
        }
        return index == count - 1 ? RecruitmentStage.ACCEPTED : RecruitmentStage.INTERVIEW;
    }
}
