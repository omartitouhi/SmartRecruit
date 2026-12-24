package com.smartrecruit.job.dto;

import com.smartrecruit.job.model.ContractType;
import com.smartrecruit.job.model.ExperienceLevel;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

import java.util.List;

/** Body of {@code POST /api/v1/jobs/alerts} (BE-JOB-07): at least one criterion, checked by the service. */
public record JobAlertRequest(
        @Size(max = 100, message = "Le nom ne doit pas dépasser 100 caractères") String name,
        @Size(max = 100, message = "La recherche ne doit pas dépasser 100 caractères") String keyword,
        @Size(max = 100, message = "Le lieu ne doit pas dépasser 100 caractères") String location,
        @Size(max = 20, message = "20 compétences au plus")
        List<@NotBlank(message = "Une compétence ne peut pas être vide")
                @Size(max = 100, message = "Une compétence ne doit pas dépasser 100 caractères") String> skills,
        ContractType contractType,
        ExperienceLevel experienceLevel) {

    public JobAlertRequest {
        name = blankToNull(name);
        keyword = blankToNull(keyword);
        location = blankToNull(location);
        skills = skills == null ? List.of() : Labels.clean(skills);
    }

    public boolean isEmpty() {
        return keyword == null && location == null && skills.isEmpty() && contractType == null && experienceLevel == null;
    }

    private static String blankToNull(String value) {
        return value == null || value.isBlank() ? null : value.strip();
    }
}
