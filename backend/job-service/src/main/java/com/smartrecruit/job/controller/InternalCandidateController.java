package com.smartrecruit.job.controller;

import com.smartrecruit.job.dto.CandidateJobDataExport;
import com.smartrecruit.job.model.Job;
import com.smartrecruit.job.model.SavedJob;
import com.smartrecruit.job.repository.JobRepository;
import com.smartrecruit.job.repository.SavedJobRepository;
import com.smartrecruit.job.service.SavedJobService;
import com.smartrecruit.job.service.SkillBadgeService;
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
        return new CandidateJobDataExport(entries, badgeService.list(candidateId));
    }

    /** Idempotent: 204 even when the candidate saved nothing. Also erases the skill badges (BE-JOB-12). */
    @DeleteMapping("/{candidateId}/saved-jobs")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void eraseSavedJobs(@PathVariable UUID candidateId) {
        savedJobService.eraseCandidate(candidateId);
        badgeService.eraseCandidate(candidateId);
    }
}
