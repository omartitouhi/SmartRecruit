package com.smartrecruit.job.dto;

import com.smartrecruit.job.model.JobAlert;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

/** A saved search of the connected candidate (BE-JOB-07). */
public record JobAlertResponse(UUID id, String name, String keyword, String location, List<String> skills,
                               String contractType, String experienceLevel, Instant createdAt) {

    public static JobAlertResponse from(JobAlert alert) {
        return new JobAlertResponse(alert.getId(), alert.getName(), alert.getKeyword(), alert.getLocation(),
                List.copyOf(alert.getSkills()), alert.getContractType(), alert.getExperienceLevel(), alert.getCreatedAt());
    }
}
