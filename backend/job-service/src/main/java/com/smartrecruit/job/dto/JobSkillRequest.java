package com.smartrecruit.job.dto;

import com.fasterxml.jackson.annotation.JsonCreator;
import com.smartrecruit.job.model.JobSkill;
import com.smartrecruit.job.security.HtmlSanitizer;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.util.List;

/**
 * One element of {@code requiredSkills} in a create or patch body (BE-JOB-18):
 * {@code {"name": "Java", "mandatory": true, "weight": 4, "minLevel": 3}}. {@code mandatory} defaults
 * to true and {@code weight} to 3. A plain string ({@code "Java"}), the format sent before BE-JOB-18,
 * is still accepted and read as a mandatory skill of weight 3.
 */
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class JobSkillRequest {

    @NotBlank(message = "Une compétence ne peut pas être vide")
    @Size(max = 100, message = "Une compétence ne doit pas dépasser 100 caractères")
    private String name;

    private Boolean mandatory;

    @Min(value = JobSkill.MIN_SCALE, message = "Le poids doit être compris entre 1 et 5")
    @Max(value = JobSkill.MAX_SCALE, message = "Le poids doit être compris entre 1 et 5")
    private Integer weight;

    @Min(value = JobSkill.MIN_SCALE, message = "Le niveau minimum doit être compris entre 1 et 5")
    @Max(value = JobSkill.MAX_SCALE, message = "Le niveau minimum doit être compris entre 1 et 5")
    private Integer minLevel;

    /**
     * Old format: the skill name alone. Jackson hands the raw text to a string creator without going
     * through the sanitizing deserializer, hence the explicit sanitization (BE-SEC-03).
     */
    @JsonCreator(mode = JsonCreator.Mode.DELEGATING)
    public static JobSkillRequest fromName(String name) {
        return new JobSkillRequest(HtmlSanitizer.toPlainText(name), null, null, null);
    }

    public JobSkill toSkill() {
        return new JobSkill(name, mandatory == null || mandatory,
                weight == null ? JobSkill.DEFAULT_WEIGHT : weight, minLevel);
    }

    public static List<JobSkill> toSkills(List<JobSkillRequest> requests) {
        return requests.stream().map(JobSkillRequest::toSkill).toList();
    }

    /** BE-JOB-18: an offer needs at least one mandatory skill. */
    public static boolean anyMandatory(List<JobSkillRequest> requests) {
        return requests.stream().anyMatch(skill -> skill != null && (skill.mandatory == null || skill.mandatory));
    }
}
