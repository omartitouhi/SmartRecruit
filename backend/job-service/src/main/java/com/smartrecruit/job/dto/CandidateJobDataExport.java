package com.smartrecruit.job.dto;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

/**
 * Personal data of a candidate held by job-service, for the export of BE-USER-05: saved offers (EXT-SAVED-01)
 * and skill badges (BE-JOB-12). {@code title} is null when the saved offer no longer exists.
 */
public record CandidateJobDataExport(List<SavedJobEntry> savedJobs, List<SkillBadgeResponse> skillBadges) {

    public record SavedJobEntry(UUID jobId, String title, Instant savedAt) {
    }
}
