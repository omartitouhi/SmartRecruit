package com.smartrecruit.application.fairness;

import com.smartrecruit.application.client.AuditClient;
import com.smartrecruit.application.client.CompanyDirectoryClient;
import com.smartrecruit.application.client.CompanyDirectoryClient.CompanySummary;
import com.smartrecruit.application.exception.ApiException;
import com.smartrecruit.application.fairness.HumanReview.Outcome;
import com.smartrecruit.application.fairness.HumanReviewDtos.MyHumanReview;
import com.smartrecruit.application.fairness.HumanReviewDtos.TeamHumanReview;
import com.smartrecruit.application.model.Application;
import com.smartrecruit.application.model.ApplicationStatus;
import com.smartrecruit.application.model.StatusHistoryEntry;
import com.smartrecruit.application.repository.ApplicationRepository;
import com.smartrecruit.application.service.ApplicationStatusMailer;
import com.smartrecruit.application.service.NotificationService;
import com.smartrecruit.application.service.RecruiterNotifier;
import com.smartrecruit.application.webhook.WebhookService;
import lombok.RequiredArgsConstructor;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;

import java.time.Clock;
import java.time.Instant;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;

/** BE-FAIR-03: a candidate asks for a person to look again, a recruiter of the company answers with an explanation. */
@Service
@RequiredArgsConstructor
public class HumanReviewService {

    private static final UUID ANY = new UUID(0, 0);
    private static final Instant NO_END = Instant.parse("9999-12-31T00:00:00Z");

    private final HumanReviewRepository reviews;
    private final ApplicationRepository applications;
    private final CompanyDirectoryClient companies;
    private final RecruiterNotifier recruiterNotifier;
    private final NotificationService notifications;
    private final ApplicationStatusMailer mailer;
    private final WebhookService webhooks;
    private final AuditClient audit;
    private final TransactionTemplate transaction;
    private final Clock clock;

    /**
     * 403 for someone else's application; 409 when there is nothing to review (accepted, withdrawn, or neither a score nor
     * a refusal), while a request waits, and after an answer unless the application was refused since.
     */
    public MyHumanReview ask(UUID candidateId, UUID applicationId, String reason) {
        Application application = find(applicationId);
        if (!application.getCandidateId().equals(candidateId)) {
            throw new ApiException(HttpStatus.FORBIDDEN, "Cette candidature ne vous appartient pas");
        }
        boolean rejected = application.getStatus() == ApplicationStatus.REJECTED;
        if (application.getStatus() == ApplicationStatus.ACCEPTED || application.getStatus() == ApplicationStatus.WITHDRAWN
                || !rejected && application.getMatchScore() == null) {
            throw new ApiException(HttpStatus.CONFLICT, "Il n'y a ni score ni refus à réexaminer pour cette candidature");
        }
        reviews.findFirstByApplicationIdOrderByRequestedAtDesc(applicationId).ifPresent(last -> {
            if (!last.answered()) {
                throw alreadyAsked();
            }
            boolean rejectedSince = rejected && application.getStatusHistory().stream()
                    .anyMatch(change -> change.getChangedAt().isAfter(last.getAnsweredAt()));
            if (!rejectedSince) {
                throw new ApiException(HttpStatus.CONFLICT, "Cette candidature a déjà été réexaminée");
            }
        });
        HumanReview review;
        try {
            review = reviews.saveAndFlush(HumanReview.builder().id(UUID.randomUUID()).applicationId(applicationId)
                    .jobId(application.getJobId()).companyId(application.getCompanyId()).candidateId(candidateId)
                    .reason(reason == null || reason.isBlank() ? null : reason.strip()).requestedAt(clock.instant()).build());
        } catch (DataIntegrityViolationException e) {
            throw alreadyAsked(); // sent twice at the same time
        }
        audit.record(candidateId, "HUMAN_REVIEW_REQUESTED", "APPLICATION", applicationId);
        try {
            recruiterNotifier.notify(companies.members(application.getCompanyId()), "HUMAN_REVIEW_REQUESTED",
                    "Un candidat demande une revue humaine de sa candidature", "/recruiter/fairness");
        } catch (ApiException e) {
            // user-service is down: the request still waits in the fairness centre.
        }
        return MyHumanReview.from(review);
    }

    public List<MyHumanReview> mine(UUID candidateId) {
        return reviews.findByCandidateIdOrderByRequestedAtDesc(candidateId).stream().map(MyHumanReview::from).toList();
    }

    /** Waiting requests, oldest first, then the answered ones, latest first. */
    public List<TeamHumanReview> ofCompany(UUID recruiterId, UUID jobId) {
        UUID companyId = companies.findByMember(recruiterId).map(CompanySummary::id).orElse(null);
        if (companyId == null) {
            return List.of();
        }
        List<HumanReview> found = reviews.inScope(companyId, jobId == null ? ANY : jobId, ANY, ApplicationStatus.WITHDRAWN,
                Instant.EPOCH, NO_END);
        Map<UUID, Application> byId = applications.findAllById(found.stream().map(HumanReview::getApplicationId).toList())
                .stream().collect(Collectors.toMap(Application::getId, Function.identity()));
        return found.stream()
                .sorted(Comparator.comparing(HumanReview::getAnsweredAt, Comparator.nullsFirst(Comparator.reverseOrder())))
                .map(review -> TeamHumanReview.from(review, byId.get(review.getApplicationId()))).toList();
    }

    /**
     * 403 for another company, 409 once answered or withdrawn. REOPENED cancels a refusal (409 otherwise): the application
     * goes back to IN_REVIEW, the only way out of REJECTED. SCORE_SET_ASIDE needs a score (409 otherwise).
     */
    public TeamHumanReview answer(UUID recruiterId, UUID reviewId, Outcome outcome, String message) {
        HumanReview review = reviews.findById(reviewId)
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "Demande de revue introuvable"));
        if (companies.findByMember(recruiterId).filter(company -> company.id().equals(review.getCompanyId())).isEmpty()) {
            throw new ApiException(HttpStatus.FORBIDDEN, "Cette candidature n'appartient pas à votre entreprise");
        }
        if (review.answered()) {
            throw new ApiException(HttpStatus.CONFLICT, "Cette demande a déjà reçu une réponse");
        }
        Application application = find(review.getApplicationId());
        if (application.getStatus() == ApplicationStatus.WITHDRAWN) {
            throw new ApiException(HttpStatus.CONFLICT, "Le candidat a retiré sa candidature");
        }
        boolean reopened = outcome == Outcome.REOPENED;
        if (reopened && application.getStatus() != ApplicationStatus.REJECTED) {
            throw new ApiException(HttpStatus.CONFLICT, "Seule une candidature refusée peut être rouverte");
        }
        if (outcome == Outcome.SCORE_SET_ASIDE && application.getMatchScore() == null) {
            throw new ApiException(HttpStatus.CONFLICT, "Cette candidature n'a pas de score à écarter");
        }
        Instant now = clock.instant();
        review.setOutcome(outcome);
        review.setMessage(message.strip());
        review.setAnsweredAt(now);
        review.setAnsweredBy(recruiterId);
        if (reopened) {
            if (!application.identityHidden()) {
                application.setAnonymous(false); // the team already knows who it is (BE-APP-09)
            }
            application.setStatus(ApplicationStatus.IN_REVIEW);
            application.getStatusHistory().add(new StatusHistoryEntry(ApplicationStatus.IN_REVIEW, now, recruiterId, review.getMessage()));
        }
        transaction.executeWithoutResult(status -> {
            reviews.save(review);
            if (reopened) {
                applications.save(application);
            }
        });
        audit.record(recruiterId, "HUMAN_REVIEW_ANSWERED", "APPLICATION", application.getId());
        if (reopened) {
            audit.record(recruiterId, "APPLICATION_STATUS_CHANGED", "APPLICATION", application.getId());
            webhooks.emit(WebhookService.APPLICATION_STATUS_CHANGED, application);
        }
        notifications.notify(review.getCandidateId(), "HUMAN_REVIEW_ANSWERED",
                reopened ? "Après une revue humaine, votre candidature est de nouveau à l'étude"
                        : "Un recruteur a répondu à votre demande de revue humaine",
                "/candidate/applications?id=" + application.getId());
        mailer.humanReviewAnswered(review.getCandidateId(), review.getJobId(), outcome, review.getMessage());
        return TeamHumanReview.from(review, application);
    }

    private Application find(UUID applicationId) {
        return applications.findById(applicationId)
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "Candidature introuvable"));
    }

    private static ApiException alreadyAsked() {
        return new ApiException(HttpStatus.CONFLICT, "Une revue humaine est déjà demandée pour cette candidature");
    }
}
