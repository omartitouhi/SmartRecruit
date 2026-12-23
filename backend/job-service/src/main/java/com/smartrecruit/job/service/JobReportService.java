package com.smartrecruit.job.service;

import com.smartrecruit.job.exception.ApiException;
import com.smartrecruit.job.model.Job;
import com.smartrecruit.job.model.JobReport;
import com.smartrecruit.job.model.JobStatus;
import com.smartrecruit.job.repository.JobReportRepository;
import com.smartrecruit.job.repository.JobRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.Instant;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.stream.Collectors;

/** BE-ADMIN-04: suspicious offers reported by candidates, then handled by an admin. */
@Service
@RequiredArgsConstructor
public class JobReportService {

    public record ReportEntry(String reason, String comment, Instant createdAt) {
    }

    /** The reporter is never named: the admin judges the offer. */
    public record ReportedJob(UUID jobId, String title, UUID companyId, JobStatus status, int count, List<ReportEntry> reports) {
    }

    private final JobReportRepository reports;
    private final JobRepository jobs;
    private final Clock clock;

    /** 404 unless published; 409 for a second report of the same candidate, whatever became of the first. */
    @Transactional
    public void report(UUID candidateId, UUID jobId, JobReport.Reason reason, String comment) {
        if (jobs.findById(jobId).filter(job -> job.getStatus() == JobStatus.PUBLISHED).isEmpty()) {
            throw new ApiException(HttpStatus.NOT_FOUND, "Offre introuvable");
        }
        if (reports.existsByJobIdAndCandidateId(jobId, candidateId)) {
            throw alreadyReported();
        }
        try {
            reports.saveAndFlush(JobReport.builder().id(UUID.randomUUID()).jobId(jobId).candidateId(candidateId)
                    .reason(reason.name()).comment(comment == null || comment.isBlank() ? null : comment.strip())
                    .createdAt(clock.instant()).build());
        } catch (DataIntegrityViolationException e) {
            throw alreadyReported();
        }
    }

    private static ApiException alreadyReported() {
        return new ApiException(HttpStatus.CONFLICT, "Vous avez déjà signalé cette offre");
    }

    /** Offers with open reports, the most reported first. */
    @Transactional(readOnly = true)
    public List<ReportedJob> pending() {
        Map<UUID, List<JobReport>> byJob = reports.findByClosedAtIsNullOrderByCreatedAtDesc().stream()
                .collect(Collectors.groupingBy(JobReport::getJobId));
        return jobs.findAllById(byJob.keySet()).stream()
                .map(job -> reported(job, byJob.get(job.getId())))
                .sorted(Comparator.comparingInt(ReportedJob::count).reversed().thenComparing(ReportedJob::title))
                .toList();
    }

    private static ReportedJob reported(Job job, List<JobReport> reports) {
        return new ReportedJob(job.getId(), job.getTitle(), job.getCompanyId(), job.getStatus(), reports.size(), reports.stream()
                .map(report -> new ReportEntry(report.getReason(), report.getComment(), report.getCreatedAt())).toList());
    }

    /** 404 when the offer has no open report. */
    @Transactional
    public void dismiss(UUID jobId) {
        if (reports.close(jobId, clock.instant()) == 0) {
            throw new ApiException(HttpStatus.NOT_FOUND, "Aucun signalement en attente pour cette offre");
        }
    }
}
