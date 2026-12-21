package com.smartrecruit.job.dto;

import com.smartrecruit.job.model.RecruitmentStage;
import com.smartrecruit.job.model.RecruitmentStep;

/** One element of {@code recruitmentSteps} (BE-JOB-21); the stage is always present. */
public record RecruitmentStepResponse(String name, String duration, RecruitmentStage stage) {

    public static RecruitmentStepResponse from(RecruitmentStep step) {
        return new RecruitmentStepResponse(step.getName(), step.getDuration(), step.getStage());
    }
}
