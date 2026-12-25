package com.smartrecruit.application.service;

import com.smartrecruit.application.calendar.InterviewCalendarSync;
import com.smartrecruit.application.client.AiMatchingClient;
import com.smartrecruit.application.client.AuditClient;
import com.smartrecruit.application.client.CandidateReadinessClient;
import com.smartrecruit.application.client.CandidateReadinessClient.Readiness;
import com.smartrecruit.application.client.CompanyDirectoryClient;
import com.smartrecruit.application.client.CompanyDirectoryClient.CompanySummary;
import com.smartrecruit.application.client.JobDirectoryClient;
import com.smartrecruit.application.client.JobDirectoryClient.JobSummary;
import com.smartrecruit.application.client.RecruiterSettingsClient;
import com.smartrecruit.application.client.RecruiterSettingsClient.RecruiterSettings;
import com.smartrecruit.application.dto.ApplyRequest;
import com.smartrecruit.application.model.ScreeningAnswer;
import com.smartrecruit.application.dto.InterviewProposalRequest;
import com.smartrecruit.application.dto.InterviewRequest;
import com.smartrecruit.application.dto.MatchScoreDto;
import com.smartrecruit.application.exception.ApiException;
import com.smartrecruit.application.mail.MailDeliveryProperties;
import com.smartrecruit.application.model.Application;
import com.smartrecruit.application.model.ApplicationStatus;
import com.smartrecruit.application.model.Interview;
import com.smartrecruit.application.model.InterviewSlot;
import com.smartrecruit.application.model.InterviewStatus;
import com.smartrecruit.application.model.RejectionReason;
import com.smartrecruit.application.model.StatusHistoryEntry;
import com.smartrecruit.application.repository.ApplicationRepository;
import com.smartrecruit.application.security.AuthenticatedUser;
import com.smartrecruit.application.webhook.WebhookService;
import lombok.RequiredArgsConstructor;
import org.springframework.data.domain.Limit;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.Comparator;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import java.util.stream.Stream;

@Service
@RequiredArgsConstructor
public class ApplicationService {

    /** At most this many upcoming interviews are listed (EXT-APP-02). */
    static final int UPCOMING_INTERVIEWS_LIMIT = 50;

    private static final int DEFAULT_INTERVIEW_MINUTES = 60;

    /** Column size of the messages of the history. */
    private static final int MESSAGE_MAX = 2000;

    private final ApplicationRepository applications;
    private final JobDirectoryClient jobs;
    private final CandidateReadinessClient readiness;
    private final CompanyDirectoryClient companies;
    private final AuditClient audit;
    private final NotificationService notificationService;
    private final ApplicationStatusMailer statusMailer;
    private final ApplicationScoring scoring;
    private final MatchScoreService matchScores;
    private final AiMatchingClient ai;
    private final InterviewCalendarSync calendarSync;
    private final RecruiterNotifier recruiterNotifier;
    private final RecruiterSettingsClient recruiterSettings;
    private final ReferralService referrals;
    private final WebhookService webhooks;
    private final MailDeliveryProperties mail;
    private final Clock clock;

    /** What the checks of an application had to read. */
    record Eligible(JobSummary job, Readiness candidate, List<ScreeningAnswer> answers) {
    }

    /**
     * BE-APP-01: checks, in the contract order: job exists (404), is published (409), deadline not passed (409,
     * EXT-JOB-01), candidate ready (422), no duplicate (409), questions answered (400, BE-JOB-09).
     */
    Eligible check(UUID candidateId, ApplyRequest request) {
        UUID jobId = request.jobId();
        JobSummary job = jobs.find(jobId).orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "Offre introuvable"));
        if (!"PUBLISHED".equals(job.status())) {
            throw new ApiException(HttpStatus.CONFLICT, "L'offre n'accepte pas de candidatures");
        }
        if (job.applicationDeadline() != null && LocalDate.ofInstant(clock.instant(), ZoneOffset.UTC).isAfter(job.applicationDeadline())) {
            throw new ApiException(HttpStatus.CONFLICT, "La date limite de candidature est dépassée");
        }
        Readiness candidate = readiness.find(candidateId).orElse(null);
        if (candidate == null || !candidate.profileComplete() || !candidate.hasCv()) {
            throw new ApiException(HttpStatus.UNPROCESSABLE_ENTITY,
                    "Profil complet et CV requis pour postuler");
        }
        if (applications.existsByJobIdAndCandidateIdAndStatusNot(jobId, candidateId, ApplicationStatus.WITHDRAWN)) {
            throw new ApiException(HttpStatus.CONFLICT, "Vous avez déjà postulé à cette offre");
        }
        return new Eligible(job, candidate, ScreeningAnswers.check(job.screeningQuestions(), request.answers()));
    }

    /** BE-APP-01, after {@link #check}: the optional cover letter is kept (EXT-APP-01), the score computed in the background (BE-MATCH-01). */
    public Application apply(UUID candidateId, ApplyRequest request) {
        Eligible eligible = check(candidateId, request);
        JobSummary job = eligible.job();
        Readiness candidate = eligible.candidate();
        List<ScreeningAnswer> answers = eligible.answers();
        UUID jobId = request.jobId();
        Instant now = clock.instant();
        Application application = Application.builder()
                .id(UUID.randomUUID()).jobId(jobId).candidateId(candidateId).companyId(job.companyId())
                .status(ApplicationStatus.RECEIVED).appliedAt(now).coverLetter(blankToNull(request.coverLetter()))
                .anonymous(Boolean.TRUE.equals(job.anonymous()))
                .screeningAnswers(answers.isEmpty() ? null : answers)
                .outOfCriteria(answers.stream().anyMatch(answer -> Boolean.FALSE.equals(answer.matches())))
                .build();
        application.getStatusHistory().add(new StatusHistoryEntry(ApplicationStatus.RECEIVED, now, candidateId));
        referrals.link(application);
        Application saved = applications.save(application);
        recruiterNotifier.applicationReceived(job);
        webhooks.emit(WebhookService.APPLICATION_RECEIVED, saved);
        // Without an analysed CV there is nothing to score; the application stays valid without a score.
        if (candidate.cvParsedAt() != null) {
            scoring.scoreInBackground(saved.getId(), candidateId, jobId, candidate.cvParsedAt(), job.updatedAt(),
                    candidate.skillsOrEmpty(), candidate.languagesOrEmpty());
        }
        return saved;
    }

    /** BE-MATCH-02: score of the candidate for a job, cached; 404 unknown job, 422 no analysed CV, 503 if the AI fails. */
    public MatchScoreDto matchPreview(UUID candidateId, UUID jobId) {
        JobSummary job = jobs.find(jobId).orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "Offre introuvable"));
        Readiness candidate = readiness.find(candidateId).orElse(null);
        if (candidate == null || candidate.cvParsedAt() == null) {
            throw new ApiException(HttpStatus.UNPROCESSABLE_ENTITY, "Un CV analysé est requis pour calculer la compatibilité");
        }
        return matchScores.scoreFor(candidateId, jobId, candidate.cvParsedAt(), job.updatedAt(),
                candidate.skillsOrEmpty(), candidate.languagesOrEmpty());
    }

    /** BE-APP-02: newest first, withdrawn ones included. */
    public List<Application> mine(UUID candidateId) {
        return applications.findByCandidateIdOrderByAppliedAtDesc(candidateId);
    }

    /**
     * BE-APP-03: active applications of a job, best score first (unscored last). A recruiter must belong
     * to the company owning the job (403), an admin sees every job.
     */
    public List<Application> receivedFor(AuthenticatedUser user, UUID jobId) {
        JobSummary job = jobs.find(jobId).orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "Offre introuvable"));
        if (!"ADMIN".equals(user.role())) {
            requireMemberOf(user.id(), job.companyId());
        }
        return applications.findByJobIdAndStatusNot(jobId, ApplicationStatus.WITHDRAWN).stream()
                .sorted(Comparator.comparing((Application a) -> a.getMatchScore() == null ? null : a.getMatchScore().getScore(),
                        Comparator.nullsLast(Comparator.reverseOrder())).thenComparing(Application::getAppliedAt))
                .toList();
    }

    /**
     * BE-APP-04: a recruiter of the owning company moves the application along
     * {@link ApplicationStatus#ALLOWED_TRANSITIONS}; WITHDRAWN is reserved for the candidate. The optional
     * {@code message} is recorded in the new history entry for the candidate (EXT-APP-01); an {@code interview}
     * may be planned in the same call, only when moving to INTERVIEW (EXT-APP-02). A {@code reason} may come
     * with REJECTED (BE-APP-08); SKILLS also records the missing skills, so the candidate knows what to work on.
     */
    public Application changeStatus(UUID recruiterId, UUID applicationId, ApplicationStatus target, String message,
                                     InterviewRequest interview, RejectionReason reason) {
        Application application = findApplication(applicationId);
        requireMemberOf(recruiterId, application.getCompanyId());
        ApplicationStatus current = application.getStatus();
        if (target == ApplicationStatus.WITHDRAWN || !current.canTransitionTo(target)) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "Transition interdite : " + current + " -> " + target);
        }
        if (interview != null && target != ApplicationStatus.INTERVIEW) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "Un entretien ne peut être planifié qu'avec le statut INTERVIEW");
        }
        if (reason != null && target != ApplicationStatus.REJECTED) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "Un motif de refus ne peut être fourni qu'avec le statut REJECTED");
        }
        String signed = signed(recruiterId, blankToNull(message));
        boolean identityHidden = application.identityHidden();
        Interview planned = interview == null ? null : toInterview(interview);
        application.setStatus(target);
        application.getStatusHistory().add(new StatusHistoryEntry(target, clock.instant(), recruiterId,
                signed, reason, reason == RejectionReason.SKILLS ? missingSkills(application) : null));
        if (planned != null) {
            application.setInterview(planned);
        }
        Application saved = applications.save(application);
        audit.record(recruiterId, "APPLICATION_STATUS_CHANGED", "APPLICATION", saved.getId());
        if (identityHidden && !saved.identityHidden()) {
            audit.record(recruiterId, "IDENTITY_REVEALED", "APPLICATION", saved.getId());
        }
        notificationService.notify(saved.getCandidateId(), "APPLICATION_STATUS_CHANGED",
                "Votre candidature est passée au statut " + target, "/candidate/applications?id=" + saved.getId());
        webhooks.emit(WebhookService.APPLICATION_STATUS_CHANGED, saved);
        statusMailer.statusChanged(saved.getCandidateId(), saved.getJobId(), target, reason, signed);
        if (planned != null) {
            audit.record(recruiterId, "INTERVIEW_SCHEDULED", "APPLICATION", saved.getId());
            calendarSync.interviewChanged(saved.getId(), recruiterId);
        }
        return saved;
    }

    /** BE-COMP-09: the recruiter's signature ends their message, when there is one and it fits. */
    private String signed(UUID recruiterId, String message) {
        return message == null ? null : signed(recruiterId, message, MESSAGE_MAX);
    }

    String signed(UUID recruiterId, String message, int maxLength) {
        String signature = recruiterSettings.of(recruiterId).signature();
        String signed = signature == null || message.endsWith(signature) ? message : message + "\n\n" + signature;
        return signed.length() > maxLength ? message : signed;
    }

    /**
     * BE-COMP-09: slots to propose for an interview, from the weekly availability of the recruiter and clear of the
     * confirmed interviews they planned (or that have no known organiser). Empty without availability.
     */
    public List<Instant> suggestSlots(UUID recruiterId, UUID applicationId, int durationMinutes) {
        Application application = requireInterviewStage(recruiterId, applicationId);
        RecruiterSettings settings = recruiterSettings.of(recruiterId);
        if (settings.availability() == null || settings.availability().isEmpty()) {
            return List.of();
        }
        Instant now = clock.instant();
        List<InterviewSuggestions.Busy> busy = applications.upcomingInterviews(application.getCompanyId(),
                        ApplicationStatus.INTERVIEW, now, Limit.unlimited()).stream()
                .map(Application::getInterview)
                .filter(interview -> interview.getProposedBy() == null || interview.getProposedBy().equals(recruiterId))
                .map(interview -> new InterviewSuggestions.Busy(interview.getScheduledAt(), interview.getScheduledAt()
                        .plus(Duration.ofMinutes(interview.getDurationMinutes() == null ? DEFAULT_INTERVIEW_MINUTES
                                : interview.getDurationMinutes()))))
                .toList();
        return InterviewSuggestions.of(settings.availability(), busy, Duration.ofMinutes(durationMinutes), settings.zone(), now);
    }

    /** From ai-service, else the mandatory skills the stored score reports missing. */
    private List<String> missingSkills(Application application) {
        return ai.missingSkills(application.getCandidateId(), application.getJobId())
                .orElseGet(() -> Optional.ofNullable(application.getMatchScore())
                        .map(MatchScoreDto::getMissingMandatorySkills).orElse(List.of()));
    }

    /** EXT-APP-02: plans or reschedules the interview of an application in INTERVIEW (else 409). */
    public Application scheduleInterview(UUID recruiterId, UUID applicationId, InterviewRequest request) {
        Application application = requireInterviewStage(recruiterId, applicationId);
        application.setInterview(toInterview(request));
        Application saved = applications.save(application);
        audit.record(recruiterId, "INTERVIEW_SCHEDULED", "APPLICATION", saved.getId());
        calendarSync.interviewChanged(saved.getId(), recruiterId);
        return saved;
    }

    /** EXT-APP-02: upcoming interviews of the recruiter's company, soonest first; none without a company. */
    public List<Application> upcomingInterviews(UUID recruiterId) {
        Optional<CompanySummary> company = companies.findByMember(recruiterId);
        if (company.isEmpty()) {
            return List.of();
        }
        return applications.upcomingInterviews(company.get().id(), ApplicationStatus.INTERVIEW, clock.instant(),
                Limit.of(UPCOMING_INTERVIEWS_LIMIT));
    }

    /** BE-APP-05: the candidate withdraws their own application, only while RECEIVED or IN_REVIEW (else 409). */
    public void withdraw(UUID candidateId, UUID applicationId) {
        Application application = findApplication(applicationId);
        if (!application.getCandidateId().equals(candidateId)) {
            throw new ApiException(HttpStatus.FORBIDDEN, "Cette candidature ne vous appartient pas");
        }
        if (application.getStatus() != ApplicationStatus.RECEIVED && application.getStatus() != ApplicationStatus.IN_REVIEW) {
            throw new ApiException(HttpStatus.CONFLICT, "Une candidature " + application.getStatus() + " ne peut plus être retirée");
        }
        application.setStatus(ApplicationStatus.WITHDRAWN);
        application.getStatusHistory().add(new StatusHistoryEntry(ApplicationStatus.WITHDRAWN, clock.instant(), candidateId));
        webhooks.emit(WebhookService.APPLICATION_STATUS_CHANGED, applications.save(application));
    }

    Application findApplication(UUID applicationId) {
        return applications.findById(applicationId)
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "Candidature introuvable"));
    }

    void requireMemberOf(UUID recruiterId, UUID companyId) {
        boolean member = companies.findByMember(recruiterId)
                .map(company -> company.id().equals(companyId)).orElse(false);
        if (!member) {
            throw new ApiException(HttpStatus.FORBIDDEN, "Cette offre n'appartient pas à votre entreprise");
        }
    }

    private Interview toInterview(InterviewRequest request) {
        if (!request.scheduledAt().isAfter(clock.instant())) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "L'entretien doit être planifié dans le futur");
        }
        return Interview.builder()
                .scheduledAt(request.scheduledAt())
                .durationMinutes(request.durationMinutes() == null ? DEFAULT_INTERVIEW_MINUTES : request.durationMinutes())
                .mode(request.mode())
                .location(blankToNull(request.location()))
                .type(request.type())
                .status(InterviewStatus.CONFIRMED)
                .build();
    }

    /**
     * BE-INT-01: a recruiter of the company proposes 1 to 5 future slots for an application in INTERVIEW (else 409);
     * replaces any previous proposal or interview. The candidate is notified.
     */
    public Application proposeInterview(UUID recruiterId, UUID applicationId, InterviewProposalRequest request) {
        Application application = requireInterviewStage(recruiterId, applicationId);
        Instant now = clock.instant();
        if (request.slots().stream().anyMatch(slot -> !slot.isAfter(now))) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "Les créneaux doivent être dans le futur");
        }
        application.setInterview(Interview.builder()
                .durationMinutes(request.durationMinutes() == null ? DEFAULT_INTERVIEW_MINUTES : request.durationMinutes())
                .mode(request.mode())
                .location(blankToNull(request.location()))
                .type(request.type())
                .status(InterviewStatus.PROPOSED)
                .slots(request.slots().stream().sorted().map(at -> new InterviewSlot(UUID.randomUUID(), at)).toList())
                .proposedBy(recruiterId)
                .build());
        Application saved = applications.save(application);
        audit.record(recruiterId, "INTERVIEW_SCHEDULED", "APPLICATION", saved.getId());
        notificationService.notify(saved.getCandidateId(), "INTERVIEW_PROPOSED",
                "Des créneaux d'entretien vous sont proposés", "/candidate/applications?id=" + saved.getId());
        calendarSync.interviewChanged(saved.getId(), recruiterId);
        return saved;
    }

    /** BE-INT-01: the recruiter cancels the interview (409 if none or already cancelled); the candidate is notified. */
    public Application cancelInterview(UUID recruiterId, UUID applicationId) {
        Application application = findApplication(applicationId);
        requireMemberOf(recruiterId, application.getCompanyId());
        Interview interview = application.getInterview();
        if (interview == null || interview.getStatus() == InterviewStatus.CANCELLED) {
            throw new ApiException(HttpStatus.CONFLICT, "Aucun entretien à annuler");
        }
        interview.setStatus(InterviewStatus.CANCELLED);
        interview.setScheduledAt(null);
        Application saved = applications.save(application);
        notificationService.notify(saved.getCandidateId(), "INTERVIEW_CANCELLED",
                "Votre entretien a été annulé", "/candidate/applications?id=" + saved.getId());
        calendarSync.interviewChanged(saved.getId(), recruiterId);
        return saved;
    }

    /**
     * BE-INT-02: the candidate confirms one of the proposed slots. 403 for someone else's application; 409 when there
     * is no proposal to answer (none, cancelled, already confirmed), when the slot is unknown or already past, or when
     * the application left INTERVIEW. The company's recruiters are notified in-app and by email (best effort).
     */
    public Application confirmInterview(UUID candidateId, UUID applicationId, UUID slotId) {
        Application application = findApplication(applicationId);
        if (!application.getCandidateId().equals(candidateId)) {
            throw new ApiException(HttpStatus.FORBIDDEN, "Cette candidature ne vous appartient pas");
        }
        Interview interview = application.getInterview();
        if (interview != null && interview.getStatus() == InterviewStatus.CONFIRMED) {
            throw new ApiException(HttpStatus.CONFLICT, "L'entretien est déjà confirmé");
        }
        if (interview == null || interview.getStatus() != InterviewStatus.PROPOSED
                || application.getStatus() != ApplicationStatus.INTERVIEW) {
            throw new ApiException(HttpStatus.CONFLICT, "Aucun créneau d'entretien à confirmer");
        }
        InterviewSlot slot = Optional.ofNullable(interview.getSlots()).orElse(List.of()).stream()
                .filter(candidate -> candidate.id().equals(slotId)).findFirst()
                .orElseThrow(() -> new ApiException(HttpStatus.CONFLICT, "Ce créneau ne fait pas partie de la proposition"));
        if (!slot.startsAt().isAfter(clock.instant())) {
            throw new ApiException(HttpStatus.CONFLICT, "Ce créneau est déjà passé");
        }
        interview.setStatus(InterviewStatus.CONFIRMED);
        interview.setScheduledAt(slot.startsAt());
        Application saved = applications.save(application);
        audit.record(candidateId, "INTERVIEW_CONFIRMED", "APPLICATION", saved.getId());
        List<UUID> recruiters = recruitersOf(saved);
        recruiters.stream().filter(recruiter -> recruiterSettings.of(recruiter).inApp("INTERVIEW_CONFIRMED"))
                .forEach(recruiter -> notificationService.notify(recruiter, "INTERVIEW_CONFIRMED",
                        "Un candidat a confirmé son créneau d'entretien", "/recruiter/jobs/" + saved.getJobId() + "/candidates"));
        statusMailer.interviewConfirmed(recruiters, saved.getJobId(), slot.startsAt());
        calendarSync.interviewChanged(saved.getId(), null);
        return saved;
    }

    /** Members of the company, plus the recruiter who proposed the slots; the proposer alone if user-service fails. */
    private List<UUID> recruitersOf(Application application) {
        List<UUID> members;
        try {
            members = companies.members(application.getCompanyId());
        } catch (ApiException e) {
            members = List.of();
        }
        UUID proposer = application.getInterview().getProposedBy();
        return Stream.concat(members.stream(), Optional.ofNullable(proposer).stream()).distinct().toList();
    }

    /**
     * BE-INT-02: the confirmed interview as an iCalendar document, for the candidate who owns the application or a
     * recruiter of the company (403 otherwise); 409 while no interview is confirmed. An interview planned directly
     * before slots existed (no status, a date) counts as confirmed.
     */
    public String interviewCalendar(AuthenticatedUser user, UUID applicationId) {
        Application application = findApplication(applicationId);
        if ("CANDIDATE".equals(user.role())) {
            if (!application.getCandidateId().equals(user.id())) {
                throw new ApiException(HttpStatus.FORBIDDEN, "Cette candidature ne vous appartient pas");
            }
        } else {
            requireMemberOf(user.id(), application.getCompanyId());
        }
        Interview interview = application.getInterview();
        if (interview == null || !interview.confirmed()) {
            throw new ApiException(HttpStatus.CONFLICT, "Aucun entretien confirmé pour cette candidature");
        }
        String jobTitle;
        try {
            jobTitle = jobs.find(application.getJobId()).map(JobSummary::title).orElse(null);
        } catch (ApiException e) {
            jobTitle = null;
        }
        // BE-INT-05: the link of the room, for an interview held in SmartRecruit.
        String location = interview.heldInApp() ? mail.link("/interviews/" + application.getId()) : interview.getLocation();
        return InterviewCalendar.render(new InterviewCalendar.Event(application.getId(), interview.getScheduledAt(),
                interview.minutes(), interview.getMode(), location, jobTitle, clock.instant()));
    }

    private Application requireInterviewStage(UUID recruiterId, UUID applicationId) {
        Application application = findApplication(applicationId);
        requireMemberOf(recruiterId, application.getCompanyId());
        if (application.getStatus() != ApplicationStatus.INTERVIEW) {
            throw new ApiException(HttpStatus.CONFLICT, "La candidature doit être au statut INTERVIEW pour planifier un entretien");
        }
        return application;
    }

    static String blankToNull(String value) {
        return value == null || value.isBlank() ? null : value.strip();
    }
}
