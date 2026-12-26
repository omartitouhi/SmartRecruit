package com.smartrecruit.job.service;

import com.smartrecruit.job.client.NotificationClient;
import com.smartrecruit.job.dto.JobAlertRequest;
import com.smartrecruit.job.dto.JobAlertResponse;
import com.smartrecruit.job.exception.ApiException;
import com.smartrecruit.job.model.Job;
import com.smartrecruit.job.model.JobAlert;
import com.smartrecruit.job.repository.JobAlertRepository;
import com.smartrecruit.job.repository.JobRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.scheduling.annotation.Async;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.event.TransactionalEventListener;

import java.time.Clock;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

/** BE-JOB-07: saved searches of the candidates, notified when a matching offer is published. */
@Service
@RequiredArgsConstructor
public class JobAlertService {

    static final int MAX_ALERTS = 5;
    private static final int TITLE_IN_MESSAGE = 150;

    private final JobAlertRepository alerts;
    private final JobRepository jobs;
    private final NotificationClient notifications;
    private final Clock clock;

    @Transactional(readOnly = true)
    public List<JobAlertResponse> list(UUID candidateId) {
        return alerts.findByCandidateIdOrderByCreatedAtDesc(candidateId).stream().map(JobAlertResponse::from).toList();
    }

    @Transactional
    public JobAlertResponse create(UUID candidateId, JobAlertRequest request) {
        if (request.isEmpty()) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "Choisissez au moins un critère de recherche");
        }
        if (alerts.countByCandidateId(candidateId) >= MAX_ALERTS) {
            throw new ApiException(HttpStatus.CONFLICT,
                    "Vous avez déjà " + MAX_ALERTS + " alertes : supprimez-en une avant d'en créer une autre");
        }
        return JobAlertResponse.from(alerts.save(JobAlert.builder()
                .id(UUID.randomUUID())
                .candidateId(candidateId)
                .name(request.name())
                .keyword(request.keyword())
                .location(request.location())
                .skills(new ArrayList<>(request.skills()))
                .contractType(request.contractType() == null ? null : request.contractType().name())
                .experienceLevel(request.experienceLevel() == null ? null : request.experienceLevel().name())
                .createdAt(clock.instant())
                .build()));
    }

    /** 404 for someone else's alert, so that its existence is not revealed. */
    @Transactional
    public void delete(UUID candidateId, UUID alertId) {
        alerts.delete(alerts.findByIdAndCandidateId(alertId, candidateId)
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "Alerte introuvable")));
    }

    @Transactional
    public void eraseCandidate(UUID candidateId) {
        alerts.deleteByCandidateId(candidateId);
    }

    /** One notification per candidate, even when several of their alerts match. */
    @Async
    @TransactionalEventListener
    @Transactional(propagation = Propagation.REQUIRES_NEW, readOnly = true)
    public void notifyMatches(JobPublished event) {
        Job job = jobs.findById(event.jobId()).orElse(null);
        if (job == null) {
            return;
        }
        // ponytail: every alert is read for each publication; filter in SQL if there are ever tens of thousands.
        List<UUID> candidates = alerts.findAll().stream().filter(alert -> alert.matches(job))
                .map(JobAlert::getCandidateId).distinct().toList();
        if (!candidates.isEmpty()) {
            String title = job.getTitle().length() > TITLE_IN_MESSAGE
                    ? job.getTitle().substring(0, TITLE_IN_MESSAGE) + "…" : job.getTitle();
            notifications.notify(candidates, "JOB_ALERT", "Une nouvelle offre correspond à votre alerte : " + title,
                    "/candidate/jobs/" + job.getId() + "?src=alert");
        }
    }
}
