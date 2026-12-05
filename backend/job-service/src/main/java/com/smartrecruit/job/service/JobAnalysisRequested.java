package com.smartrecruit.job.service;

import com.smartrecruit.job.model.Job;
import com.smartrecruit.job.model.JobSections;

import java.util.UUID;

/**
 * Published inside the transaction that creates or changes an offer; the AI analysis only starts
 * once it has committed. Carries the text in sections (BE-JOB-17), the description being their
 * concatenation.
 */
public record JobAnalysisRequested(UUID jobId, String title, JobSections sections) {

    public static JobAnalysisRequested of(Job job) {
        return new JobAnalysisRequested(job.getId(), job.getTitle(), JobSections.of(job));
    }
}
