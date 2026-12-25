package com.smartrecruit.job.controller;

import com.smartrecruit.job.dto.CandidateJobDataExport;
import com.smartrecruit.job.model.Job;
import com.smartrecruit.job.model.SavedJob;
import com.smartrecruit.job.repository.JobInvitationRepository;
import com.smartrecruit.job.repository.JobReportRepository;
import com.smartrecruit.job.repository.JobRepository;
import com.smartrecruit.job.repository.SavedJobRepository;
import com.smartrecruit.job.repository.TestAttemptRepository;
import com.smartrecruit.job.service.SavedJobService;
import com.smartrecruit.job.service.JobAlertService;
import com.smartrecruit.job.service.SkillBadgeService;
import com.smartrecruit.job.service.TechnicalTestService;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.stream.Collectors;

/**
 * Personal data of a candidate held by job-service, erased by user-service when the candidate
 * deletes their account (BE-SEC-02, EXT-SAVED-01) and exported on request (BE-USER-05). Not routed by the api-gateway.
 */
@RestController
@RequestMapping("/internal/v1/candidates")
@PreAuthorize("hasRole('SERVICE')")
@RequiredArgsConstructor
public class InternalCandidateController {

    private final SavedJobService savedJobService;
    private final SkillBadgeService badgeService;
    private final JobAlertService alertService;
    private final TechnicalTestService testService;
    private final TestAttemptRepository attempts;
    private final JobReportRepository reports;
    private final JobInvitationRepository invitations;
    private final SavedJobRepository savedJobs;
    private final JobRepository jobs;

    /** Right of access and portability (BE-USER-05): saved offers and skill badges, empty lists when none. */
    @GetMapping("/{candidateId}/export")
    @Transactional(readOnly = true)
    public CandidateJobDataExport export(@PathVariable UUID candidateId) {
        List<SavedJob> saved = savedJobs.findByCandidateIdOrderBySavedAtDesc(candidateId);
        Map<UUID, String> titles = jobs.findAllById(saved.stream().map(SavedJob::getJobId).toList()).stream()
                .collect(Collectors.toMap(Job::getId, Job::getTitle));
        List<CandidateJobDataExport.SavedJobEntry> entries = saved.stream()
                .map(s -> new CandidateJobDataExport.SavedJobEntry(s.getJobId(), titles.get(s.getJobId()), s.getSavedAt()))
                .toList();
        return new CandidateJobDataExport(entries, badgeService.list(candidateId), alertService.list(candidateId),
                attempts.findByCandidateId(candidateId).stream()
                        .map(a -> new CandidateJobDataExport.TestEntry(a.getJobId(), a.getStartedAt(), a.getSubmittedAt(), a.getScore(),
                                a.getSubmissions().stream().map(s -> new CandidateJobDataExport.CodeEntry(s.language().name(), s.code())).toList()))
                        .toList(),
                reports.findByCandidateIdOrderByCreatedAtDesc(candidateId).stream()
                        .map(r -> new CandidateJobDataExport.ReportEntry(r.getJobId(), r.getReason(), r.getComment(), r.getCreatedAt()))
                        .toList(),
                invitations.findByCandidateIdOrderByInvitedAtDesc(candidateId).stream()
                        .map(i -> new CandidateJobDataExport.InvitationEntry(i.getJobId(), i.getInvitedAt()))
                        .toList());
    }

    /** Idempotent: 204 even when the candidate saved nothing. Also erases the skill badges (BE-JOB-12), alerts (BE-JOB-07) tests (BE-JOB-11) and reports (BE-ADMIN-04). */
    @DeleteMapping("/{candidateId}/saved-jobs")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Transactional
    public void eraseSavedJobs(@PathVariable UUID candidateId) {
        savedJobService.eraseCandidate(candidateId);
        badgeService.eraseCandidate(candidateId);
        alertService.eraseCandidate(candidateId);
        testService.eraseCandidate(candidateId);
        reports.deleteByCandidateId(candidateId);
        invitations.deleteByCandidateId(candidateId);
    }
}
