package com.smartrecruit.application.controller;

import com.smartrecruit.application.aiinterview.AiInterviewRecordingRepository;
import com.smartrecruit.application.aiinterview.AiInterviewRepository;
import com.smartrecruit.application.callnotes.CallNotesService;
import com.smartrecruit.application.fairness.HumanReviewRepository;
import com.smartrecruit.application.mentoring.MentoringService;
import com.smartrecruit.application.model.Application;
import com.smartrecruit.application.offer.HiringDocumentRepository;
import com.smartrecruit.application.offer.OfferLetterRepository;
import com.smartrecruit.application.offer.OnboardingItemRepository;
import com.smartrecruit.application.offer.OnboardingRepository;
import com.smartrecruit.application.repository.ApplicationMessageRepository;
import com.smartrecruit.application.repository.ApplicationNoteRepository;
import com.smartrecruit.application.reference.ReferenceService;
import com.smartrecruit.application.repository.ApplicationRepository;
import com.smartrecruit.application.repository.CompanyReviewRepository;
import com.smartrecruit.application.repository.InterviewEvaluationRepository;
import com.smartrecruit.application.repository.NotificationRepository;
import com.smartrecruit.application.repository.PendingApplicationRepository;
import com.smartrecruit.application.push.PushSubscriptionRepository;
import com.smartrecruit.application.repository.ReferralRepository;
import com.smartrecruit.application.room.RoomMessageRepository;
import com.smartrecruit.application.room.RoomPeerRepository;
import com.smartrecruit.application.service.RecruitmentEventService;
import com.smartrecruit.application.tracker.TrackedApplicationRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.UUID;

/**
 * Right to be forgotten (BE-SEC-02, extended by EXT-APP-01/03): called by user-service once a candidate deleted
 * their account. Deletes the reviews they wrote (BE-COMP-06), clears their cover letters, the message threads (BE-MSG-01), the team notes and the interview evaluations (BE-INT-03) about their
 * applications; idempotent.
 */
@RestController
@RequestMapping("/internal/v1/candidates")
@PreAuthorize("hasRole('SERVICE')")
@RequiredArgsConstructor
public class InternalCandidateDataController {

    private final ApplicationRepository applications;
    private final ApplicationNoteRepository notes;
    private final NotificationRepository notifications;
    private final InterviewEvaluationRepository evaluations;
    private final CompanyReviewRepository reviews;
    private final ReferralRepository referrals;
    private final ApplicationMessageRepository messages;
    private final PushSubscriptionRepository pushSubscriptions;
    private final RoomPeerRepository roomPeers;
    private final RoomMessageRepository roomMessages;
    private final HumanReviewRepository humanReviews;
    private final HiringDocumentRepository hiringDocuments;
    private final OnboardingItemRepository onboardingItems;
    private final OnboardingRepository onboardings;
    private final OfferLetterRepository offerLetters;
    private final RecruitmentEventService events;
    private final AiInterviewRepository firstInterviews;
    private final AiInterviewRecordingRepository recordings;
    private final PendingApplicationRepository pendingApplications;
    private final TrackedApplicationRepository trackedApplications;
    private final MentoringService mentoring;
    private final ReferenceService references;
    private final CallNotesService callNotes;

    @DeleteMapping("/{candidateId}/data")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Transactional
    public void erase(@PathVariable UUID candidateId) {
        List<UUID> ids = applications.findByCandidateId(candidateId).stream().map(Application::getId).toList();
        if (!ids.isEmpty()) {
            notes.deleteByApplicationIds(ids);
            messages.deleteByApplicationIds(ids);
            evaluations.deleteByApplicationIds(ids);
            referrals.deleteByApplicationIdIn(ids);
            roomPeers.deleteByApplicationIds(ids);
            roomMessages.deleteByApplicationIds(ids);
            recordings.deleteByApplicationIds(ids);
        }
        applications.clearCoverLetters(candidateId);
        notifications.deleteByUserId(candidateId);
        pushSubscriptions.deleteByUserId(candidateId);
        reviews.deleteByCandidateId(candidateId);
        pendingApplications.deleteByCandidateId(candidateId);
        trackedApplications.deleteByCandidateId(candidateId);
        humanReviews.deleteByCandidateId(candidateId);
        firstInterviews.deleteByCandidateId(candidateId);
        // BE-OFFER-03: the signed letter included, the company downloads its copy.
        hiringDocuments.deleteByCandidateId(candidateId);
        onboardingItems.deleteByCandidateId(candidateId);
        onboardings.deleteByCandidateId(candidateId);
        offerLetters.deleteByCandidateId(candidateId);
        events.eraseCandidate(candidateId);
        mentoring.eraseCandidate(candidateId);
        references.eraseCandidate(candidateId);
        callNotes.eraseCandidate(candidateId);
    }
}
