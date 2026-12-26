package com.smartrecruit.application.controller;

import com.smartrecruit.application.aiinterview.AiInterviewService;
import com.smartrecruit.application.callnotes.CallNotesService;
import com.smartrecruit.application.dto.CandidateDataExport;
import com.smartrecruit.application.fairness.HumanReviewService;
import com.smartrecruit.application.mentoring.MentoringService;
import com.smartrecruit.application.model.Application;
import com.smartrecruit.application.offer.OfferLetterService;
import com.smartrecruit.application.offer.OnboardingService;
import com.smartrecruit.application.repository.ApplicationMessageRepository;
import com.smartrecruit.application.reference.ReferenceService;
import com.smartrecruit.application.repository.ApplicationRepository;
import com.smartrecruit.application.repository.CompanyReviewRepository;
import com.smartrecruit.application.repository.EventRegistrationRepository;
import com.smartrecruit.application.repository.NotificationRepository;
import com.smartrecruit.application.repository.PendingApplicationRepository;
import com.smartrecruit.application.tracker.TrackerService;
import lombok.RequiredArgsConstructor;
import org.springframework.data.domain.Pageable;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.UUID;

/**
 * Right of access and portability (BE-USER-05): called by user-service to build the candidate's export.
 * Empty lists when the candidate has no data here.
 */
@RestController
@RequestMapping("/internal/v1/candidates")
@PreAuthorize("hasRole('SERVICE')")
@RequiredArgsConstructor
public class InternalCandidateExportController {

    private final ApplicationRepository applications;
    private final NotificationRepository notifications;
    private final CompanyReviewRepository reviews;
    private final ApplicationMessageRepository messages;
    private final EventRegistrationRepository registrations;
    private final PendingApplicationRepository pendingApplications;
    private final HumanReviewService humanReviews;
    private final OfferLetterService offerLetters;
    private final OnboardingService onboardings;
    private final AiInterviewService firstInterviews;
    private final TrackerService tracker;
    private final MentoringService mentoring;
    private final ReferenceService references;
    private final CallNotesService callNotes;

    @GetMapping("/{candidateId}/export")
    @Transactional(readOnly = true)
    public CandidateDataExport export(@PathVariable UUID candidateId) {
        List<Application> applied = applications.findByCandidateIdOrderByAppliedAtDesc(candidateId);
        return CandidateDataExport.of(applied,
                notifications.findByUserIdOrderByCreatedAtDesc(candidateId, Pageable.unpaged()).getContent(),
                reviews.findByCandidateIdOrderByCreatedAtDesc(candidateId),
                messages.findByApplicationIdInOrderBySentAtAsc(applied.stream().map(Application::getId).toList()),
                registrations.findByCandidateIdOrderByRegisteredAtDesc(candidateId),
                pendingApplications.findByCandidateIdOrderByCreatedAtDesc(candidateId),
                humanReviews.mine(candidateId),
                offerLetters.mine(candidateId), onboardings.mine(candidateId), firstInterviews.mine(candidateId),
                tracker.export(candidateId), mentoring.bookings(candidateId), references.mine(candidateId),
                callNotes.mine(candidateId));
    }
}
