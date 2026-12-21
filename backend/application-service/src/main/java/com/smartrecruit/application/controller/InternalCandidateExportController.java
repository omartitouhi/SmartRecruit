package com.smartrecruit.application.controller;

import com.smartrecruit.application.dto.CandidateDataExport;
import com.smartrecruit.application.repository.ApplicationRepository;
import com.smartrecruit.application.repository.CompanyReviewRepository;
import com.smartrecruit.application.repository.NotificationRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.data.domain.Pageable;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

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

    @GetMapping("/{candidateId}/export")
    @Transactional(readOnly = true)
    public CandidateDataExport export(@PathVariable UUID candidateId) {
        return CandidateDataExport.of(applications.findByCandidateIdOrderByAppliedAtDesc(candidateId),
                notifications.findByUserIdOrderByCreatedAtDesc(candidateId, Pageable.unpaged()).getContent(),
                reviews.findByCandidateIdOrderByCreatedAtDesc(candidateId));
    }
}
