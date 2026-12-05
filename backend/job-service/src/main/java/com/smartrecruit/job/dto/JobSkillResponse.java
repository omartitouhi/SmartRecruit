package com.smartrecruit.job.dto;

import com.smartrecruit.job.model.JobSkill;

/**
 * A skill of an offer as returned by the API (BE-JOB-18). Never null but {@code minLevel}: skills
 * stored before BE-JOB-18 come out mandatory with weight 3.
 */
public record JobSkillResponse(String name, boolean mandatory, int weight, Integer minLevel) {

    public static JobSkillResponse from(JobSkill skill) {
        return new JobSkillResponse(skill.getName(), skill.isMandatory(), skill.effectiveWeight(), skill.getMinLevel());
    }
}
