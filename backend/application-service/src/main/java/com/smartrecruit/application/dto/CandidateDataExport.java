package com.smartrecruit.application.dto;

import com.smartrecruit.application.model.Application;
import com.smartrecruit.application.model.ApplicationStatus;
import com.smartrecruit.application.model.CompanyReview;
import com.smartrecruit.application.model.Interview;
import com.smartrecruit.application.model.InterviewMode;
import com.smartrecruit.application.model.InterviewSlot;
import com.smartrecruit.application.model.InterviewStatus;
import com.smartrecruit.application.model.Notification;
import com.smartrecruit.application.model.StatusHistoryEntry;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

/**
 * Personal data of a candidate held by application-service, for the export of BE-USER-05 (right of access and
 * portability). Only what the candidate can already see: no team notes or ratings (EXT-APP-03), no recruiter
 * identifiers ({@code changedBy}, {@code proposedBy}).
 */
public record CandidateDataExport(List<ExportedApplication> applications, List<ExportedMessage> messages,
                                  List<ExportedInterview> interviews, List<NotificationResponse> notifications,
                                  List<ReviewDtos.MyReview> reviews) {

    public record ExportedApplication(UUID id, UUID jobId, ApplicationStatus status, Instant appliedAt, String coverLetter,
                                      MatchScoreDto matchScore, List<ExportedStatusChange> statusHistory) {
    }

    public record ExportedStatusChange(ApplicationStatus status, Instant changedAt, String message) {
    }

    /** An explanation a recruiter addressed to the candidate with a status change (EXT-APP-01). */
    public record ExportedMessage(UUID applicationId, ApplicationStatus status, Instant sentAt, String message) {
    }

    public record ExportedInterview(UUID applicationId, InterviewStatus status, Instant scheduledAt,
                                    Integer durationMinutes, InterviewMode mode, String location, List<Instant> proposedSlots) {
    }

    public static CandidateDataExport of(List<Application> applications, List<Notification> notifications,
                                         List<CompanyReview> reviews) {
        List<ExportedApplication> exported = applications.stream().map(CandidateDataExport::application).toList();
        List<ExportedMessage> messages = applications.stream()
                .flatMap(application -> application.getStatusHistory().stream()
                        .filter(entry -> entry.getMessage() != null)
                        .map(entry -> new ExportedMessage(application.getId(), entry.getStatus(), entry.getChangedAt(),
                                entry.getMessage())))
                .toList();
        List<ExportedInterview> interviews = applications.stream()
                .filter(application -> application.getInterview() != null)
                .map(application -> interview(application.getId(), application.getInterview()))
                .toList();
        return new CandidateDataExport(exported, messages, interviews,
                notifications.stream().map(NotificationResponse::from).toList(),
                reviews.stream().map(ReviewDtos.MyReview::from).toList());
    }

    private static ExportedApplication application(Application application) {
        List<ExportedStatusChange> history = application.getStatusHistory().stream()
                .map(CandidateDataExport::statusChange)
                .toList();
        return new ExportedApplication(application.getId(), application.getJobId(), application.getStatus(),
                application.getAppliedAt(), application.getCoverLetter(), application.getMatchScore(), history);
    }

    private static ExportedStatusChange statusChange(StatusHistoryEntry entry) {
        return new ExportedStatusChange(entry.getStatus(), entry.getChangedAt(), entry.getMessage());
    }

    private static ExportedInterview interview(UUID applicationId, Interview interview) {
        List<Instant> slots = interview.getSlots() == null ? List.of()
                : interview.getSlots().stream().map(InterviewSlot::startsAt).toList();
        return new ExportedInterview(applicationId, interview.getStatus(), interview.getScheduledAt(),
                interview.getDurationMinutes(), interview.getMode(), interview.getLocation(), slots);
    }
}
