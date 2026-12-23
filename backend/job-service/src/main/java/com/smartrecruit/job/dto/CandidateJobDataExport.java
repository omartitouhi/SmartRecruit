package com.smartrecruit.job.dto;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

/**
 * Personal data of a candidate held by job-service, for the export of BE-USER-05: saved offers (EXT-SAVED-01)
 * skill badges (BE-JOB-12), alerts (BE-JOB-07), technical tests (BE-JOB-11) and reported offers (BE-ADMIN-04). {@code title} is null when the saved offer no longer exists.
 */
public record CandidateJobDataExport(List<SavedJobEntry> savedJobs, List<SkillBadgeResponse> skillBadges,
                                     List<JobAlertResponse> alerts, List<TestEntry> technicalTests,
                                     List<ReportEntry> jobReports) {

    public record ReportEntry(UUID jobId, String reason, String comment, Instant createdAt) {
    }

    public record TestEntry(UUID jobId, Instant startedAt, Instant submittedAt, Integer score) {
    }

    public record SavedJobEntry(UUID jobId, String title, Instant savedAt) {
    }
}
