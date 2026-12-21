package com.smartrecruit.job.service;

import com.smartrecruit.job.model.ContractType;
import com.smartrecruit.job.model.EducationLevel;
import com.smartrecruit.job.model.Job;
import com.smartrecruit.job.model.JobLanguage;
import com.smartrecruit.job.model.JobSections;
import com.smartrecruit.job.model.JobSkill;
import com.smartrecruit.job.model.WorkMode;

import java.util.List;
import java.util.UUID;

/**
 * Published inside the transaction that creates or changes an offer; the AI analysis only starts
 * once it has committed. Carries the text in sections (BE-JOB-17), the description being their
 * concatenation, the structured skills with their weight (AI-MATCH-05) and the facts the candidate
 * preferences are compared with (AI-REC-05), the required languages and the minimum education
 * (BE-JOB-19). Two events of the same offer are equal when nothing the AI uses has changed.
 */
public record JobAnalysisRequested(UUID jobId, String title, JobSections sections, List<JobSkill> skills,
                                   Facts facts, List<JobLanguage> languages, EducationLevel minEducation) {

    /** Contract, work mode, city and monthly salary range of the offer. */
    public record Facts(ContractType contractType, WorkMode workMode, String location, Integer salaryMin,
                        Integer salaryMax) {
    }

    public JobAnalysisRequested(UUID jobId, String title, JobSections sections) {
        this(jobId, title, sections, List.of(), null, List.of(), null);
    }

    public static JobAnalysisRequested of(Job job) {
        return new JobAnalysisRequested(job.getId(), job.getTitle(), JobSections.of(job),
                job.getRequiredSkills().stream().map(JobSkill::normalized).toList(),
                new Facts(job.getContractType(), job.getWorkMode() == null ? WorkMode.ON_SITE : job.getWorkMode(),
                        job.getLocation(), job.getSalaryMin(), job.getSalaryMax()),
                List.copyOf(job.getRequiredLanguages()), job.getMinEducation());
    }
}
