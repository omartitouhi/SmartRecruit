package com.smartrecruit.application.dto;

import com.smartrecruit.application.aiinterview.AiInterviewDtos;
import com.smartrecruit.application.callnotes.CallNotesDtos;
import com.smartrecruit.application.fairness.HumanReviewDtos;
import com.smartrecruit.application.mentoring.MentoringDtos;
import com.smartrecruit.application.model.Application;
import com.smartrecruit.application.model.ApplicationMessage;
import com.smartrecruit.application.model.ApplicationStatus;
import com.smartrecruit.application.model.CompanyReview;
import com.smartrecruit.application.model.EventRegistration;
import com.smartrecruit.application.model.Interview;
import com.smartrecruit.application.model.InterviewMode;
import com.smartrecruit.application.model.InterviewSlot;
import com.smartrecruit.application.model.InterviewStatus;
import com.smartrecruit.application.model.Notification;
import com.smartrecruit.application.model.PendingApplication;
import com.smartrecruit.application.model.RejectionReason;
import com.smartrecruit.application.model.ScreeningAnswer;
import com.smartrecruit.application.model.StatusHistoryEntry;
import com.smartrecruit.application.offer.OfferDtos;
import com.smartrecruit.application.reference.ReferenceDtos;
import com.smartrecruit.application.tracker.TrackerDtos;

import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;
import java.util.stream.Stream;

/**
 * Personal data of a candidate held by application-service, for the export of BE-USER-05 (right of access and
 * portability). Only what the candidate can already see: no team notes or ratings (EXT-APP-03), no recruiter
 * identifiers ({@code changedBy}, {@code proposedBy}).
 */
public record CandidateDataExport(List<ExportedApplication> applications, List<ExportedMessage> messages,
                                  List<ExportedInterview> interviews, List<NotificationResponse> notifications,
                                  List<ReviewDtos.MyReview> reviews, List<ExportedConversationMessage> conversations,
                                  List<ExportedEvent> events, List<ExportedPendingApplication> pendingApplications,
                                  List<HumanReviewDtos.MyHumanReview> humanReviews,
                                  List<OfferDtos.MyLetter> offerLetters, List<ExportedOnboarding> onboardings,
                                  List<AiInterviewDtos.MyInterview> firstInterviews,
                                  List<TrackerDtos.TrackedResponse> trackedApplications,
                                  List<MentoringDtos.Booking> mentoringSessions,
                                  List<ReferenceDtos.MyRequest> references, List<CallNotesDtos.MyNotes> interviewNotes) {

    /** Application waiting for the candidate to verify their email (BE-APP-11). */
    public record ExportedPendingApplication(UUID jobId, Instant createdAt, String coverLetter, List<ApplyRequest.Answer> answers) {
    }

    /** Checklist of the first day (BE-OFFER-04), without the recruiter in charge; the files are downloaded from the space of the candidate. */
    public record ExportedOnboarding(UUID applicationId, String jobTitle, LocalDate startDate, List<OfferDtos.ItemResponse> items) {
    }

    /** Recruiting event the candidate registered to (BE-EVT-01). */
    public record ExportedEvent(UUID eventId, Instant registeredAt) {
    }

    public record ExportedApplication(UUID id, UUID jobId, ApplicationStatus status, Instant appliedAt, String coverLetter,
                                      MatchScoreDto matchScore, List<ExportedStatusChange> statusHistory,
                                      List<ScreeningAnswer> screeningAnswers) {
    }

    public record ExportedStatusChange(ApplicationStatus status, Instant changedAt, String message,
                                       RejectionReason rejectionReason, List<String> missingSkills) {
    }

    /** An explanation a recruiter addressed to the candidate with a status change (EXT-APP-01). */
    public record ExportedMessage(UUID applicationId, ApplicationStatus status, Instant sentAt, String message) {
    }

    /** Message of the thread of an application (BE-MSG-01), written by the candidate or by the company. */
    public record ExportedConversationMessage(UUID applicationId, boolean fromCandidate, Instant sentAt, String content) {
    }

    public record ExportedInterview(UUID applicationId, InterviewStatus status, Instant scheduledAt,
                                    Integer durationMinutes, InterviewMode mode, String location, List<Instant> proposedSlots) {
    }

    public static CandidateDataExport of(List<Application> applications, List<Notification> notifications,
                                         List<CompanyReview> reviews, List<ApplicationMessage> conversations,
                                         List<EventRegistration> events, List<PendingApplication> pending,
                                         List<HumanReviewDtos.MyHumanReview> humanReviews,
                                         List<OfferDtos.MyLetter> offerLetters, List<OfferDtos.OnboardingResponse> onboardings,
                                         List<AiInterviewDtos.MyInterview> firstInterviews,
                                         List<TrackerDtos.TrackedResponse> trackedApplications,
                                         List<MentoringDtos.Booking> mentoringSessions,
                                         List<ReferenceDtos.MyRequest> references, List<CallNotesDtos.MyNotes> interviewNotes) {
        List<ExportedApplication> exported = applications.stream().map(CandidateDataExport::application).toList();
        List<ExportedMessage> messages = applications.stream()
                .flatMap(application -> application.candidateHistory().stream()
                        .filter(entry -> entry.getMessage() != null)
                        .map(entry -> new ExportedMessage(application.getId(), entry.getStatus(), entry.getChangedAt(),
                                entry.getMessage())))
                .toList();
        List<ExportedInterview> interviews = applications.stream()
                .flatMap(application -> Stream.concat(
                        application.earlierInterviews().stream().map(past -> new ExportedInterview(application.getId(),
                                InterviewStatus.CONFIRMED, past.scheduledAt(), past.durationMinutes(), past.mode(), null, List.of())),
                        Stream.ofNullable(application.getInterview()).map(interview -> interview(application.getId(), interview))))
                .toList();
        return new CandidateDataExport(exported, messages, interviews,
                notifications.stream().map(NotificationResponse::from).toList(),
                reviews.stream().map(ReviewDtos.MyReview::from).toList(),
                conversations.stream().map(message -> new ExportedConversationMessage(message.getApplicationId(),
                        message.isFromCandidate(), message.getSentAt(), message.getContent())).toList(),
                events.stream().map(event -> new ExportedEvent(event.getEventId(), event.getRegisteredAt())).toList(),
                pending.stream().map(waiting -> new ExportedPendingApplication(waiting.getJobId(), waiting.getCreatedAt(),
                        waiting.getCoverLetter(), waiting.getAnswers())).toList(),
                humanReviews, offerLetters,
                onboardings.stream().map(arrival -> new ExportedOnboarding(arrival.applicationId(), arrival.jobTitle(),
                        arrival.startDate(), arrival.items())).toList(), firstInterviews, trackedApplications, mentoringSessions, references,
                interviewNotes);
    }

    private static ExportedApplication application(Application application) {
        List<ExportedStatusChange> history = application.candidateHistory().stream()
                .map(CandidateDataExport::statusChange)
                .toList();
        return new ExportedApplication(application.getId(), application.getJobId(), application.getStatus(),
                application.getAppliedAt(), application.getCoverLetter(), application.getMatchScore(), history,
                application.getScreeningAnswers() == null ? List.of()
                        : application.getScreeningAnswers().stream().map(ScreeningAnswer::withoutVerdict).toList());
    }

    private static ExportedStatusChange statusChange(StatusHistoryEntry entry) {
        return new ExportedStatusChange(entry.getStatus(), entry.getChangedAt(), entry.getMessage(),
                entry.getRejectionReason(), entry.getMissingSkills());
    }

    private static ExportedInterview interview(UUID applicationId, Interview interview) {
        List<Instant> slots = interview.getSlots() == null ? List.of()
                : interview.getSlots().stream().map(InterviewSlot::startsAt).toList();
        return new ExportedInterview(applicationId, interview.getStatus(), interview.getScheduledAt(),
                interview.getDurationMinutes(), interview.getMode(), interview.getLocation(), slots);
    }
}
