package com.smartrecruit.application.aiinterview;

import com.smartrecruit.application.aiinterview.AiInterview.Exchange;
import com.smartrecruit.application.aiinterview.AiInterview.Mode;
import com.smartrecruit.application.aiinterview.AiInterview.Review;
import com.smartrecruit.application.aiinterview.AiInterview.Status;
import com.smartrecruit.application.aiinterview.AiInterviewDtos.MyInterview;
import com.smartrecruit.application.aiinterview.AiInterviewDtos.ReviewRequest;
import com.smartrecruit.application.aiinterview.AiInterviewDtos.StartRequest;
import com.smartrecruit.application.aiinterview.AiInterviewDtos.TeamInterview;
import com.smartrecruit.application.aiinterview.AiInterviewDtos.TeamSummary;
import com.smartrecruit.application.aiinterview.AiInterviewRecordings.Sound;
import com.smartrecruit.application.aiinterview.AiInterviewSetup.Question;
import com.smartrecruit.application.client.AiInterviewClient;
import com.smartrecruit.application.client.AiInterviewClient.Turn;
import com.smartrecruit.application.client.AuditClient;
import com.smartrecruit.application.client.CompanyDirectoryClient;
import com.smartrecruit.application.client.JobDirectoryClient;
import com.smartrecruit.application.exception.ApiException;
import com.smartrecruit.application.model.Application;
import com.smartrecruit.application.repository.ApplicationRepository;
import com.smartrecruit.application.security.AuthenticatedUser;
import com.smartrecruit.application.security.HtmlSanitizer;
import com.smartrecruit.application.service.RecruiterNotifier;
import lombok.RequiredArgsConstructor;
import org.springframework.dao.OptimisticLockingFailureException;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;
import java.util.stream.IntStream;

/**
 * BE-AIINT-03 to 05: the candidate answers when it suits them, with the AI or without it, and the company reads what they said.
 * Nothing here changes the status of an application: a person decides.
 */
@Service
@RequiredArgsConstructor
public class AiInterviewService {

    private final AiInterviewRepository interviews;
    private final AiInterviewRecordings recordings;
    private final AiInterviewNotes notes;
    private final ApplicationRepository applications;
    private final AiInterviewClient ai;
    private final CompanyDirectoryClient companies;
    private final JobDirectoryClient jobs;
    private final RecruiterNotifier recruiterNotifier;
    private final AuditClient audit;
    private final TransactionTemplate transaction;
    private final Clock clock;

    // ---- Candidate ----

    public List<MyInterview> mine(UUID candidateId) {
        List<AiInterview> found = interviews.findByCandidateIdOrderByInvitedAtDesc(candidateId);
        Map<UUID, Application> byId = applications.findAllById(found.stream().map(AiInterview::getApplicationId).toList()).stream()
                .collect(Collectors.toMap(Application::getId, Function.identity()));
        return found.stream().filter(interview -> byId.containsKey(interview.getApplicationId()))
                .map(interview -> toMine(interview, byId.get(interview.getApplicationId()))).toList();
    }

    MyInterview mine(UUID candidateId, UUID applicationId) {
        return toMine(findMine(candidateId, applicationId), application(applicationId));
    }

    /** With the AI, only after an explicit agreement (400 without it); the voice is recorded only if they agreed to that too. */
    MyInterview start(UUID candidateId, UUID applicationId, StartRequest request) {
        AiInterview interview = findMine(candidateId, applicationId);
        requireOpen(interview);
        if (interview.getStatus() != Status.INVITED) {
            throw AiInterviewInvitations.conflict("Cet entretien est déjà commencé");
        }
        boolean withAi = request.mode() == Mode.AI;
        if (withAi && interview.isWithoutAiOnly()) {
            throw AiInterviewInvitations.conflict("Vous avez retiré votre accord : répondez sans IA");
        }
        if (withAi && !request.consent()) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "Donnez votre accord, ou choisissez de répondre sans IA");
        }
        interview.setMode(request.mode());
        interview.setConsentAt(withAi ? clock.instant() : null);
        interview.setVoiceConsent(withAi && request.voice());
        interview.setStatus(Status.IN_PROGRESS);
        AiInterview saved = save(interview);
        audit.record(candidateId, withAi ? "AI_INTERVIEW_CONSENT_GIVEN" : "AI_INTERVIEW_REFUSED", "APPLICATION", applicationId);
        return toMine(saved, application(applicationId));
    }

    /**
     * @param step  number of answers the candidate saw as given: 409 when another one came in between
     * @param audio null for a written answer; 403 without the agreement to be recorded
     */
    MyInterview answer(UUID candidateId, UUID applicationId, int step, String rawAnswer, byte[] audio) {
        AiInterview interview = findMine(candidateId, applicationId);
        requireRunning(interview, Mode.AI);
        if (step != interview.getExchanges().size()) {
            throw answeredMeanwhile();
        }
        String answer = HtmlSanitizer.toPlainText(rawAnswer).strip();
        if (answer.length() > AiInterviewDtos.ANSWER_MAX) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "3000 caractères au plus");
        }
        Sound sound = audio == null || answer.isEmpty() ? null : AiInterviewRecordings.accept(audio);
        if (sound != null && !interview.isVoiceConsent()) {
            throw new ApiException(HttpStatus.FORBIDDEN, "Vous n'avez pas accepté l'enregistrement de votre voix");
        }
        UUID recordingId = sound == null ? null : UUID.randomUUID();
        List<Exchange> given = new ArrayList<>(interview.getExchanges());
        given.add(new Exchange(interview.currentQuestion(), interview.currentText(), interview.getPendingFollowUp() != null, answer,
                recordingId, clock.instant()));
        interview.setPendingFollowUp(null);
        interview.setExchanges(given);
        interview.setPendingFollowUp(answer.isEmpty() ? null : followUp(interview));
        boolean finished = interview.currentText() == null;
        if (finished) {
            complete(interview);
        }
        AiInterview saved;
        try {
            saved = transaction.execute(status -> {
                if (sound != null) {
                    recordings.store(recordingId, applicationId, sound);
                }
                return interviews.saveAndFlush(interview);
            });
        } catch (OptimisticLockingFailureException e) {
            throw answeredMeanwhile();
        }
        if (finished) {
            notes.prepare(applicationId);
            tellCompany(saved);
        }
        return toMine(saved, application(applicationId));
    }

    /** The follow-up of the AI on the last answer, null for none. */
    private String followUp(AiInterview interview) {
        int question = interview.getExchanges().getLast().question();
        List<Exchange> topic = interview.getExchanges().stream().filter(exchange -> exchange.question() == question).toList();
        if (topic.size() > interview.getFollowUps()) {
            return null;
        }
        List<String> others = IntStream.range(0, interview.getQuestions().size()).filter(at -> at != question)
                .mapToObj(at -> interview.getQuestions().get(at).text()).toList();
        return ai.followUp(interview.getJobTitle(), topic.stream().map(exchange -> new Turn(exchange.text(), exchange.answer(), exchange.followUp()))
                .toList(), others).filter(text -> !text.isBlank() && text.length() <= 600).orElse(null);
    }

    /** Without AI: every answer at once, read by a person only. */
    MyInterview submitForm(UUID candidateId, UUID applicationId, List<String> answers) {
        AiInterview interview = findMine(candidateId, applicationId);
        requireRunning(interview, Mode.WITHOUT_AI);
        List<Question> questions = interview.getQuestions();
        if (answers.size() != questions.size() || answers.stream().allMatch(String::isBlank)) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "Répondez à au moins une question");
        }
        Instant now = clock.instant();
        interview.setExchanges(IntStream.range(0, questions.size())
                .mapToObj(at -> new Exchange(at, questions.get(at).text(), false, answers.get(at).strip(), null, now)).toList());
        complete(interview);
        AiInterview saved = save(interview);
        tellCompany(saved);
        return toMine(saved, application(applicationId));
    }

    /**
     * BE-AIINT-04: the candidate takes back their agreement. Answers, recordings, notes and review are erased at once, and the
     * form without AI is offered while the application is open.
     */
    MyInterview withdrawConsent(UUID candidateId, UUID applicationId) {
        AiInterview interview = findMine(candidateId, applicationId);
        if (interview.getMode() != Mode.AI || interview.getStatus() == Status.ERASED) {
            throw AiInterviewInvitations.conflict("Il n'y a pas d'accord à retirer");
        }
        boolean active = AiInterviewInvitations.ACTIVE.contains(application(applicationId).getStatus());
        clear(interview, active ? Status.INVITED : Status.ERASED);
        interview.setMode(null);
        interview.setConsentAt(null);
        interview.setVoiceConsent(false);
        interview.setWithoutAiOnly(true);
        interview.setCompletedAt(null);
        if (active) {
            Instant fresh = clock.instant().plus(Duration.ofDays(interview.getDaysToAnswer()));
            interview.setExpiresAt(fresh.isAfter(interview.getExpiresAt()) ? fresh : interview.getExpiresAt());
            interview.setDeleteAfter(interview.getExpiresAt().plus(Duration.ofDays(interview.getRetentionDays())));
        }
        AiInterview saved = transaction.execute(status -> {
            recordings.delete(applicationId);
            return interviews.saveAndFlush(interview);
        });
        audit.record(candidateId, "AI_INTERVIEW_CONSENT_WITHDRAWN", "APPLICATION", applicationId);
        return toMine(saved, application(applicationId));
    }

    // ---- Company ----

    List<TeamSummary> ofJob(UUID recruiterId, UUID jobId) {
        UUID companyId = jobs.find(jobId).orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "Offre introuvable")).companyId();
        requireMember(recruiterId, companyId);
        return interviews.findByJobId(jobId).stream().map(interview -> TeamSummary.from(interview, clock.instant())).toList();
    }

    TeamInterview ofApplication(UUID recruiterId, UUID applicationId) {
        AiInterview interview = find(applicationId);
        requireMember(recruiterId, interview.getCompanyId());
        if (interview.getStatus() == Status.COMPLETED) {
            audit.record(recruiterId, "AI_INTERVIEW_VIEWED", "APPLICATION", applicationId);
        }
        return TeamInterview.from(interview, application(applicationId), clock.instant());
    }

    /** What a person concludes, criterion by criterion; the last one written stays. */
    TeamInterview review(UUID recruiterId, UUID applicationId, ReviewRequest request) {
        AiInterview interview = find(applicationId);
        requireMember(recruiterId, interview.getCompanyId());
        if (interview.getStatus() != Status.COMPLETED) {
            throw AiInterviewInvitations.conflict("Le candidat n'a pas encore terminé son entretien");
        }
        List<String> criteria = interview.getQuestions().stream().map(Question::criterion).toList();
        if (!request.ratings().keySet().equals(Set.copyOf(criteria))) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "Notez chaque critère, et seulement eux : " + String.join(", ", criteria));
        }
        Map<String, Integer> ratings = new LinkedHashMap<>();
        criteria.forEach(criterion -> ratings.put(criterion, request.ratings().get(criterion)));
        String comment = request.comment() == null || request.comment().isBlank() ? null : request.comment().strip();
        interview.setReview(new Review(ratings, comment, recruiterId, clock.instant()));
        AiInterview saved = save(interview);
        audit.record(recruiterId, "AI_INTERVIEW_REVIEWED", "APPLICATION", applicationId);
        return TeamInterview.from(saved, application(applicationId), clock.instant());
    }

    /** The candidate, or the company once the interview is over and the identity known. */
    Sound recording(AuthenticatedUser user, UUID applicationId, int step) {
        boolean candidate = "CANDIDATE".equals(user.role());
        AiInterview interview = candidate ? findMine(user.id(), applicationId) : find(applicationId);
        if (!candidate) {
            requireMember(user.id(), interview.getCompanyId());
            if (interview.getStatus() != Status.COMPLETED || application(applicationId).identityHidden()) {
                throw new ApiException(HttpStatus.FORBIDDEN, "Cet enregistrement n'est pas accessible pour l'instant");
            }
        }
        UUID recordingId = step >= 0 && step < interview.getExchanges().size() ? interview.getExchanges().get(step).recordingId() : null;
        if (recordingId == null) {
            throw new ApiException(HttpStatus.NOT_FOUND, "Enregistrement introuvable");
        }
        Sound sound = recordings.read(recordingId);
        if (!candidate) {
            audit.record(user.id(), "AI_INTERVIEW_RECORDING_PLAYED", "APPLICATION", applicationId);
        }
        return sound;
    }

    // ---- Retention ----

    /** BE-AIINT-04: what is past its retention period is erased, answered or not. */
    void purge() {
        for (AiInterview interview : interviews.findByDeleteAfterBeforeAndStatusNot(clock.instant(), Status.ERASED)) {
            clear(interview, Status.ERASED);
            try {
                transaction.executeWithoutResult(status -> {
                    recordings.delete(interview.getApplicationId());
                    interviews.saveAndFlush(interview);
                });
            } catch (OptimisticLockingFailureException e) {
                // Changed at the same moment: the next run looks at it again.
            }
        }
    }

    private static void clear(AiInterview interview, Status status) {
        interview.setStatus(status);
        interview.setExchanges(List.of());
        interview.setPendingFollowUp(null);
        interview.setNotes(null);
        interview.setReview(null);
    }

    // ---- Rules ----

    private void complete(AiInterview interview) {
        Instant now = clock.instant();
        interview.setStatus(Status.COMPLETED);
        interview.setCompletedAt(now);
        interview.setDeleteAfter(now.plus(Duration.ofDays(interview.getRetentionDays())));
    }

    private void tellCompany(AiInterview interview) {
        List<UUID> recipients;
        try {
            recipients = interview.getInvitedBy() != null ? List.of(interview.getInvitedBy()) : companies.members(interview.getCompanyId());
        } catch (ApiException e) {
            return; // user-service is down: the interview still shows on the application.
        }
        recruiterNotifier.notify(recipients, "AI_INTERVIEW", "Un candidat a terminé son premier entretien"
                + (interview.getJobTitle() == null ? "" : " pour « " + interview.getJobTitle() + " »"),
                "/recruiter/first-interviews/" + interview.getApplicationId());
    }

    private MyInterview toMine(AiInterview interview, Application application) {
        Instant now = clock.instant();
        return MyInterview.from(interview, application, open(interview, application, now), now);
    }

    private static boolean open(AiInterview interview, Application application, Instant now) {
        return (interview.getStatus() == Status.INVITED || interview.getStatus() == Status.IN_PROGRESS) && !interview.expired(now)
                && AiInterviewInvitations.ACTIVE.contains(application.getStatus());
    }

    private void requireOpen(AiInterview interview) {
        if (!open(interview, application(interview.getApplicationId()), clock.instant())) {
            throw AiInterviewInvitations.conflict(interview.expired(clock.instant()) ? "Le délai de réponse est dépassé" : "Cet entretien est terminé");
        }
    }

    private void requireRunning(AiInterview interview, Mode mode) {
        requireOpen(interview);
        if (interview.getStatus() != Status.IN_PROGRESS || interview.getMode() != mode) {
            throw AiInterviewInvitations.conflict("Choisissez d'abord comment répondre");
        }
    }

    private AiInterview save(AiInterview interview) {
        try {
            return interviews.saveAndFlush(interview);
        } catch (OptimisticLockingFailureException e) {
            throw AiInterviewInvitations.conflict("Cet entretien vient de changer : rechargez la page");
        }
    }

    private AiInterview find(UUID applicationId) {
        return interviews.findById(applicationId).orElseThrow(AiInterviewService::unknown);
    }

    /** 404 as well for the interview of someone else. */
    private AiInterview findMine(UUID candidateId, UUID applicationId) {
        return interviews.findById(applicationId).filter(found -> found.getCandidateId().equals(candidateId))
                .orElseThrow(AiInterviewService::unknown);
    }

    private Application application(UUID applicationId) {
        return applications.findById(applicationId).orElseThrow(AiInterviewService::unknown);
    }

    private void requireMember(UUID recruiterId, UUID companyId) {
        if (companies.findByMember(recruiterId).filter(company -> company.id().equals(companyId)).isEmpty()) {
            throw new ApiException(HttpStatus.FORBIDDEN, "Cette candidature n'appartient pas à votre entreprise");
        }
    }

    private static ApiException unknown() {
        return new ApiException(HttpStatus.NOT_FOUND, "Aucun premier entretien pour cette candidature");
    }

    private static ApiException answeredMeanwhile() {
        return AiInterviewInvitations.conflict("Cette réponse est déjà enregistrée : rechargez la page");
    }
}
