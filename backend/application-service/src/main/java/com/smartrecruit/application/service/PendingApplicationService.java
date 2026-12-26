package com.smartrecruit.application.service;

import com.smartrecruit.application.dto.ApplyRequest;
import com.smartrecruit.application.exception.ApiException;
import com.smartrecruit.application.model.PendingApplication;
import com.smartrecruit.application.repository.PendingApplicationRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;

import java.time.Clock;
import java.util.List;
import java.util.UUID;

/**
 * BE-APP-11: a visitor who creates an account while applying does not have a verified email yet. Their application waits
 * here, out of sight of the recruiter, and is sent when they open the link of the verification email.
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class PendingApplicationService {

    private final PendingApplicationRepository pending;
    private final ApplicationService applications;
    private final NotificationService notifications;
    private final Clock clock;

    /** Same checks and errors as an application; a second one for the same offer replaces the first. */
    public PendingApplication save(UUID candidateId, ApplyRequest request) {
        applications.check(candidateId, request);
        PendingApplication waiting = pending.findByCandidateIdAndJobId(candidateId, request.jobId())
                .orElseGet(() -> PendingApplication.builder().id(UUID.randomUUID()).candidateId(candidateId).jobId(request.jobId()).build());
        waiting.setCoverLetter(ApplicationService.blankToNull(request.coverLetter()));
        waiting.setAnswers(request.answers());
        waiting.setSource(request.source());
        waiting.setCreatedAt(clock.instant());
        return pending.save(waiting);
    }

    public List<PendingApplication> of(UUID candidateId) {
        return pending.findByCandidateIdOrderByCreatedAtDesc(candidateId);
    }

    /**
     * Sends the waiting applications of a candidate whose email is verified. One refused in the meantime (offer closed,
     * for example) is dropped and the candidate told why; one that could not be sent stays for the next call.
     */
    public void submit(UUID candidateId) {
        for (PendingApplication waiting : of(candidateId)) {
            if (pending.claim(waiting.getId()) == 0) {
                continue;
            }
            try {
                applications.apply(candidateId, waiting.toRequest());
            } catch (ApiException refused) {
                if (refused.getStatus().is5xxServerError()) {
                    keep(waiting, refused);
                } else {
                    notifications.notify(candidateId, "APPLICATION_NOT_SENT",
                            "Votre candidature n'a pas pu être envoyée : " + refused.getMessage(), "/candidate/jobs/" + waiting.getJobId());
                }
            } catch (RuntimeException failure) {
                keep(waiting, failure);
            }
        }
    }

    private void keep(PendingApplication waiting, RuntimeException failure) {
        log.warn("Candidature en attente {} non envoyée, nouvel essai plus tard : {}", waiting.getId(), failure.getMessage());
        pending.save(waiting);
    }
}
