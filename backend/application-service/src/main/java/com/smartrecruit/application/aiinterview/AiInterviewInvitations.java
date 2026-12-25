package com.smartrecruit.application.aiinterview;

import com.smartrecruit.application.aiinterview.AiInterview.Status;
import com.smartrecruit.application.aiinterview.AiInterviewDtos.Announcement;
import com.smartrecruit.application.aiinterview.AiInterviewDtos.InvitationResult;
import com.smartrecruit.application.aiinterview.AiInterviewDtos.SetupRequest;
import com.smartrecruit.application.aiinterview.AiInterviewDtos.SetupResponse;
import com.smartrecruit.application.aiinterview.AiInterviewDtos.TeamSummary;
import com.smartrecruit.application.aiinterview.AiInterviewSetup.Question;
import com.smartrecruit.application.client.AuditClient;
import com.smartrecruit.application.client.CompanyDirectoryClient;
import com.smartrecruit.application.client.JobDirectoryClient;
import com.smartrecruit.application.client.JobDirectoryClient.JobSummary;
import com.smartrecruit.application.dto.PipelineDtos.BulkFailure;
import com.smartrecruit.application.exception.ApiException;
import com.smartrecruit.application.model.Application;
import com.smartrecruit.application.model.ApplicationStatus;
import com.smartrecruit.application.repository.ApplicationRepository;
import com.smartrecruit.application.service.ApplicationStatusMailer;
import com.smartrecruit.application.service.NotificationService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.dao.OptimisticLockingFailureException;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.EnumSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;

/** BE-AIINT-01, BE-AIINT-02: a company attaches a first interview to an offer and invites its candidates. */
@Slf4j
@Service
@RequiredArgsConstructor
public class AiInterviewInvitations {

    static final Set<ApplicationStatus> ACTIVE = EnumSet.of(ApplicationStatus.RECEIVED, ApplicationStatus.IN_REVIEW, ApplicationStatus.INTERVIEW);

    private final AiInterviewSetupRepository setups;
    private final AiInterviewRepository interviews;
    private final ApplicationRepository applications;
    private final JobDirectoryClient jobs;
    private final CompanyDirectoryClient companies;
    private final NotificationService notifications;
    private final ApplicationStatusMailer mailer;
    private final AuditClient audit;
    private final Clock clock;

    /** The questions proposed to start with until the company saves its own. */
    SetupResponse setup(UUID recruiterId, UUID jobId) {
        JobSummary job = ownJob(recruiterId, jobId);
        return SetupResponse.from(setups.findById(jobId).orElseGet(() -> AiInterviewSetup.proposed(jobId, job.companyId())));
    }

    SetupResponse save(UUID recruiterId, UUID jobId, SetupRequest request) {
        JobSummary job = ownJob(recruiterId, jobId);
        List<Question> questions = request.questions().stream()
                .map(question -> new Question(question.criterion().strip(), question.text().strip())).toList();
        if (questions.stream().map(question -> question.criterion().toLowerCase(Locale.ROOT)).distinct().count() != questions.size()) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "Donnez un critère différent à chaque question");
        }
        AiInterviewSetup saved = setups.save(AiInterviewSetup.builder().jobId(jobId).companyId(job.companyId()).enabled(request.enabled())
                .autoInvite(request.enabled() && request.autoInvite()).questions(questions).followUps(request.followUps())
                .daysToAnswer(request.daysToAnswer()).retentionDays(request.retentionDays()).updatedBy(recruiterId)
                .updatedAt(clock.instant()).build());
        audit.record(recruiterId, "AI_INTERVIEW_CONFIGURED", "JOB", jobId);
        return SetupResponse.from(saved);
    }

    Announcement announcement(UUID jobId) {
        return setups.findById(jobId).filter(AiInterviewSetup::isEnabled)
                .map(setup -> new Announcement(true, setup.getQuestions().size(), setup.getDaysToAnswer(), setup.getRetentionDays()))
                .orElse(new Announcement(false, 0, 0, 0));
    }

    /** 409 while the interview of the offer is off; what an application prevents is reported for that application only. */
    InvitationResult invite(UUID recruiterId, UUID jobId, List<UUID> applicationIds) {
        JobSummary job = ownJob(recruiterId, jobId);
        AiInterviewSetup setup = setups.findById(jobId).filter(AiInterviewSetup::isEnabled)
                .orElseThrow(() -> new ApiException(HttpStatus.CONFLICT, "Activez d'abord le premier entretien de cette offre"));
        List<TeamSummary> invited = new ArrayList<>();
        List<BulkFailure> failed = new ArrayList<>();
        for (UUID id : applicationIds.stream().distinct().toList()) {
            try {
                Application application = applications.findById(id).filter(found -> jobId.equals(found.getJobId()))
                        .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "Candidature introuvable"));
                invited.add(TeamSummary.from(invite(application, setup, job.title(), recruiterId), clock.instant()));
            } catch (ApiException e) {
                failed.add(new BulkFailure(id, e.getMessage()));
            }
        }
        return new InvitationResult(invited, failed);
    }

    /** Offer that invites by itself. Best effort: an application never fails because of it. */
    public void applied(Application application, String jobTitle) {
        try {
            setups.findById(application.getJobId()).filter(setup -> setup.isEnabled() && setup.isAutoInvite())
                    .ifPresent(setup -> invite(application, setup, jobTitle, null));
        } catch (RuntimeException e) {
            log.warn("Invitation au premier entretien non envoyée pour la candidature {} : {}", application.getId(), e.getMessage());
        }
    }

    /** Once expired, a new invitation gives more time and keeps the answers already given. */
    private AiInterview invite(Application application, AiInterviewSetup setup, String jobTitle, UUID recruiterId) {
        if (!ACTIVE.contains(application.getStatus())) {
            throw conflict("Cette candidature n'est plus en cours");
        }
        Instant now = clock.instant();
        AiInterview interview = interviews.findById(application.getId()).orElse(null);
        if (interview != null && !interview.expired(now)) {
            throw conflict(interview.getStatus() == Status.INVITED || interview.getStatus() == Status.IN_PROGRESS
                    ? "Ce candidat est déjà invité" : "Ce candidat a déjà passé son premier entretien");
        }
        Instant expiresAt = now.plus(Duration.ofDays(setup.getDaysToAnswer()));
        if (interview == null) {
            interview = AiInterview.builder().applicationId(application.getId()).jobId(application.getJobId())
                    .companyId(application.getCompanyId()).candidateId(application.getCandidateId())
                    .jobTitle(jobTitle == null || jobTitle.length() <= 200 ? jobTitle : jobTitle.substring(0, 200)).status(Status.INVITED)
                    .questions(setup.getQuestions()).followUps(setup.getFollowUps()).daysToAnswer(setup.getDaysToAnswer())
                    .retentionDays(setup.getRetentionDays()).invitedAt(now).exchanges(List.of()).build();
        }
        interview.setInvitedBy(recruiterId);
        interview.setExpiresAt(expiresAt);
        // Answers given then left unfinished are erased as well.
        interview.setDeleteAfter(expiresAt.plus(Duration.ofDays(interview.getRetentionDays())));
        AiInterview saved;
        try {
            saved = interviews.saveAndFlush(interview);
        } catch (DataIntegrityViolationException | OptimisticLockingFailureException e) {
            throw conflict("Ce candidat est déjà invité"); // two recruiters at the same time
        }
        if (recruiterId != null) {
            audit.record(recruiterId, "AI_INTERVIEW_INVITED", "APPLICATION", application.getId());
        }
        String news = "Un premier entretien vous attend" + (jobTitle == null ? "" : " pour « " + jobTitle + " »")
                + " : vous avez " + setup.getDaysToAnswer() + " jours pour y répondre, quand vous voulez";
        String link = "/candidate/first-interview/" + application.getId();
        notifications.notify(application.getCandidateId(), "AI_INTERVIEW", news, link);
        mailer.news(application.getCandidateId(), "Votre premier entretien",
                news + ". Il est mené par une IA ; si vous préférez, vous pouvez répondre aux mêmes questions sans IA", link);
        return saved;
    }

    private JobSummary ownJob(UUID recruiterId, UUID jobId) {
        JobSummary job = jobs.find(jobId).orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "Offre introuvable"));
        if (companies.findByMember(recruiterId).filter(company -> company.id().equals(job.companyId())).isEmpty()) {
            throw new ApiException(HttpStatus.FORBIDDEN, "Cette offre n'appartient pas à votre entreprise");
        }
        return job;
    }

    static ApiException conflict(String message) {
        return new ApiException(HttpStatus.CONFLICT, message);
    }
}
