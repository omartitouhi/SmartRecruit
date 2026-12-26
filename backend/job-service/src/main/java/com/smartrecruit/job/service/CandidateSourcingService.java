package com.smartrecruit.job.service;

import com.smartrecruit.job.client.AiRecommendationClient;
import com.smartrecruit.job.client.AiRecommendationClient.AiCandidate;
import com.smartrecruit.job.client.CompanyDirectoryClient.CompanySummary;
import com.smartrecruit.job.client.NotificationClient;
import com.smartrecruit.job.client.TalentSearchClient;
import com.smartrecruit.job.dto.RecommendedCandidate;
import com.smartrecruit.job.exception.ApiException;
import com.smartrecruit.job.model.Job;
import com.smartrecruit.job.model.JobInvitation;
import com.smartrecruit.job.model.JobStatus;
import com.smartrecruit.job.repository.JobInvitationRepository;
import com.smartrecruit.job.repository.JobRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.client.HttpClientErrorException;
import org.springframework.web.client.RestClientException;

import java.time.Clock;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;

/** Finds candidates of the talent search for an offer (BE-REC-02) and invites them to apply (FE-COMP-07). */
@Slf4j
@Service
@RequiredArgsConstructor
public class CandidateSourcingService {

    private static final int TITLE_IN_MESSAGE = 120;

    private final JobRepository jobs;
    private final JobInvitationRepository invitations;
    private final RecruiterCompanies recruiterCompanies;
    private final TalentSearchClient talents;
    private final AiRecommendationClient ai;
    private final NotificationClient notifications;
    private final Clock clock;

    /** Best score first, at most the 20 ai-service keeps. */
    public List<RecommendedCandidate> recommend(UUID recruiterId, UUID jobId) {
        CompanySummary company = recruiterCompanies.requireMembership(recruiterId);
        ownJob(company, jobId);
        List<AiCandidate> ranked;
        Map<String, Map<String, Object>> profiles;
        try {
            List<UUID> findable = talents.findable(company.id());
            ranked = findable.isEmpty() ? List.of() : ai.recommendCandidates(jobId, findable);
            profiles = talents.profiles(company.id(), ranked.stream().map(AiCandidate::candidateId).toList()).stream()
                    .collect(Collectors.toMap(profile -> String.valueOf(profile.get("id")), profile -> profile));
        } catch (HttpClientErrorException.NotFound e) {
            throw new ApiException(HttpStatus.SERVICE_UNAVAILABLE,
                    "L'analyse de cette offre n'est pas terminée, réessayez dans un instant");
        } catch (RestClientException e) {
            log.warn("Candidats recommandés indisponibles pour l'offre {} : {}", jobId, e.getMessage());
            throw unavailable();
        }
        Set<UUID> invited = invitations.findByJobId(jobId).stream().map(JobInvitation::getCandidateId).collect(Collectors.toSet());
        return ranked.stream().filter(candidate -> profiles.containsKey(candidate.candidateId().toString()))
                .sorted(Comparator.comparingDouble(AiCandidate::score).reversed())
                .map(candidate -> new RecommendedCandidate(profiles.get(candidate.candidateId().toString()), candidate.score(),
                        candidate.matchedSkills(), candidate.explanation(), invited.contains(candidate.candidateId())))
                .toList();
    }

    /** One notification to the candidate; 409 when the offer is not open or the candidate was already invited. */
    public void invite(UUID recruiterId, UUID jobId, UUID candidateId) {
        CompanySummary company = recruiterCompanies.requireMembership(recruiterId);
        Job job = ownJob(company, jobId);
        if (job.getStatus() != JobStatus.PUBLISHED) {
            throw new ApiException(HttpStatus.CONFLICT, "Publiez l'offre avant d'inviter des candidats");
        }
        try {
            if (talents.profiles(company.id(), List.of(candidateId)).isEmpty()) {
                throw new ApiException(HttpStatus.NOT_FOUND, "Ce candidat n'est pas dans la CVthèque");
            }
        } catch (RestClientException e) {
            log.warn("Invitation impossible, user-service indisponible : {}", e.getMessage());
            throw unavailable();
        }
        if (invitations.existsByJobIdAndCandidateId(jobId, candidateId)) {
            throw alreadyInvited();
        }
        try {
            invitations.saveAndFlush(JobInvitation.builder().id(UUID.randomUUID()).jobId(jobId).candidateId(candidateId)
                    .invitedAt(clock.instant()).build());
        } catch (DataIntegrityViolationException e) {
            throw alreadyInvited();
        }
        String title = job.getTitle().length() > TITLE_IN_MESSAGE ? job.getTitle().substring(0, TITLE_IN_MESSAGE) + "…" : job.getTitle();
        String name = company.name() == null ? "Une entreprise" : company.name();
        notifications.notify(List.of(candidateId), "JOB_INVITATION",
                (name.length() > 80 ? name.substring(0, 80) + "…" : name) + " vous invite à postuler : " + title,
                "/candidate/jobs/" + jobId + "?src=invitation");
    }

    private Job ownJob(CompanySummary company, UUID jobId) {
        Job job = jobs.findById(jobId).orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "Offre introuvable"));
        if (!company.id().equals(job.getCompanyId())) {
            throw new ApiException(HttpStatus.FORBIDDEN, "Cette offre appartient à une autre entreprise");
        }
        return job;
    }

    private static ApiException alreadyInvited() {
        return new ApiException(HttpStatus.CONFLICT, "Ce candidat a déjà été invité à postuler à cette offre");
    }

    private static ApiException unavailable() {
        return new ApiException(HttpStatus.SERVICE_UNAVAILABLE,
                "Les candidats recommandés sont temporairement indisponibles, réessayez plus tard");
    }
}
