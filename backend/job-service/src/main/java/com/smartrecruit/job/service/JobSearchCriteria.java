package com.smartrecruit.job.service;

import com.smartrecruit.job.model.ContractType;
import com.smartrecruit.job.model.ExperienceLevel;
import com.smartrecruit.job.model.JobStatus;
import com.smartrecruit.job.model.WorkMode;

import java.util.List;

/**
 * Query parameters of {@code GET /api/v1/jobs}; every field is optional. {@code companyId} is a
 * company UUID or {@code me}, {@code status} is only honoured for admins and a recruiter's own offers.
 * {@code workMode} and {@code minSalary} come from EXT-JOB-01,
 * {@code language} from BE-JOB-19, {@code category} and
 * {@code tag} from BE-JOB-22, {@code benefit} from BE-JOB-23.
 */
public record JobSearchCriteria(
        String keyword,
        String location,
        List<String> skills,
        ContractType contractType,
        ExperienceLevel experienceLevel,
        String companyId,
        JobStatus status,
        WorkMode workMode,
        Integer minSalary,
        String language,
        String category,
        String tag,
        String benefit
) {

    JobSearchCriteria withoutLocation() {
        return new JobSearchCriteria(keyword, null, skills, contractType, experienceLevel, companyId, status, workMode, minSalary, language, category, tag, benefit);
    }

    JobSearchCriteria withoutContractType() {
        return new JobSearchCriteria(keyword, location, skills, null, experienceLevel, companyId, status, workMode, minSalary, language, category, tag, benefit);
    }

    JobSearchCriteria withoutExperienceLevel() {
        return new JobSearchCriteria(keyword, location, skills, contractType, null, companyId, status, workMode, minSalary, language, category, tag, benefit);
    }
}
