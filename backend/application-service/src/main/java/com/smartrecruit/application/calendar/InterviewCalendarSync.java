package com.smartrecruit.application.calendar;

import com.smartrecruit.application.client.JobDirectoryClient;
import com.smartrecruit.application.client.JobDirectoryClient.JobSummary;
import com.smartrecruit.application.exception.ApiException;
import com.smartrecruit.application.mail.MailDeliveryProperties;
import com.smartrecruit.application.model.Application;
import com.smartrecruit.application.model.Interview;
import com.smartrecruit.application.model.InterviewMode;
import com.smartrecruit.application.model.InterviewStatus;
import com.smartrecruit.application.repository.ApplicationRepository;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.Executor;
import java.util.concurrent.Executors;
import java.util.function.Function;

/**
 * BE-INT-04: mirrors an interview in the connected calendars of the recruiters involved: the one who proposed it and
 * the one who acted, plus everyone already holding an event for it. A confirmed interview is created or updated;
 * a re-proposed (slots again) or cancelled one is deleted. Runs in the background on a single thread, so the changes
 * of one interview are applied in order, and never fails the business action (best effort: errors are logged).
 */
@Service
@Slf4j
public class InterviewCalendarSync {

    private static final int DEFAULT_MINUTES = 60;

    private final CalendarConnectionService connectionService;
    private final CalendarConnectionRepository connections;
    private final CalendarEventLinkRepository links;
    private final ApplicationRepository applications;
    private final JobDirectoryClient jobs;
    private final MailDeliveryProperties mail;
    private final Clock clock;
    private final Executor executor;

    @Autowired
    public InterviewCalendarSync(CalendarConnectionService connectionService, CalendarConnectionRepository connections,
                                 CalendarEventLinkRepository links, ApplicationRepository applications,
                                 JobDirectoryClient jobs, MailDeliveryProperties mail, Clock clock) {
        this(connectionService, connections, links, applications, jobs, mail, clock,
                Executors.newSingleThreadExecutor(Thread.ofVirtual().name("calendar-sync").factory()));
    }

    InterviewCalendarSync(CalendarConnectionService connectionService, CalendarConnectionRepository connections,
                          CalendarEventLinkRepository links, ApplicationRepository applications, JobDirectoryClient jobs,
                          MailDeliveryProperties mail, Clock clock, Executor executor) {
        this.connectionService = connectionService;
        this.connections = connections;
        this.links = links;
        this.applications = applications;
        this.jobs = jobs;
        this.mail = mail;
        this.clock = clock;
        this.executor = executor;
    }

    /**
     * The interview of {@code applicationId} was proposed, scheduled, confirmed or cancelled. Returns at once; does
     * nothing when no provider is configured.
     *
     * @param actorId recruiter who made the change, null when it is the candidate
     */
    public void interviewChanged(UUID applicationId, UUID actorId) {
        if (!connectionService.anyConfigured()) {
            return;
        }
        executor.execute(() -> {
            try {
                sync(applicationId, actorId);
            } catch (RuntimeException e) {
                log.warn("Calendar sync of application {} failed: {}", applicationId, e.getMessage());
            }
        });
    }

    void sync(UUID applicationId, UUID actorId) {
        Optional<Application> application = applications.findById(applicationId);
        List<CalendarEventLink> existing = links.findByApplicationId(applicationId);
        Interview interview = application.map(Application::getInterview).orElse(null);
        if (!confirmed(interview)) {
            existing.forEach(this::delete);
            return;
        }
        Set<UUID> participants = new LinkedHashSet<>();
        Optional.ofNullable(interview.getProposedBy()).ifPresent(participants::add);
        Optional.ofNullable(actorId).ifPresent(participants::add);
        existing.forEach(link -> participants.add(link.getUserId()));
        CalendarApiClient.EventDetails details = details(application.get(), interview);
        connections.findByUserIdIn(participants).stream()
                .filter(connection -> connection.getStatus() == CalendarConnectionStatus.CONNECTED)
                .filter(connection -> connectionService.configured(connection.getProvider()))
                .forEach(connection -> upsert(applicationId, connection, existing, details));
    }

    private static boolean confirmed(Interview interview) {
        return interview != null && interview.getScheduledAt() != null
                && (interview.getStatus() == null || interview.getStatus() == InterviewStatus.CONFIRMED);
    }

    private void upsert(UUID applicationId, CalendarConnection connection, List<CalendarEventLink> existing,
                        CalendarApiClient.EventDetails details) {
        CalendarApiClient client = connectionService.client(connection.getProvider());
        CalendarProperties.Provider config = connectionService.config(connection.getProvider());
        Optional<CalendarEventLink> link = existing.stream()
                .filter(candidate -> candidate.getUserId().equals(connection.getUserId())
                        && candidate.getProvider() == connection.getProvider())
                .findFirst();
        try {
            boolean updated = link.isPresent() && withToken(connection,
                    token -> client.updateEvent(config, token, link.get().getExternalEventId(), details));
            if (updated) {
                link.get().setSyncedAt(clock.instant());
                links.save(link.get());
                return;
            }
            String eventId = withToken(connection, token -> client.createEvent(config, token, details));
            CalendarEventLink saved = link.orElseGet(() -> CalendarEventLink.builder().id(UUID.randomUUID())
                    .applicationId(applicationId).userId(connection.getUserId()).provider(connection.getProvider()).build());
            saved.setExternalEventId(eventId);
            saved.setSyncedAt(clock.instant());
            links.save(saved);
        } catch (CalendarAccessRevokedException | CalendarProviderException e) {
            log.warn("Calendar {} event of application {} for {} not synced: {}", connection.getProvider(), applicationId,
                    connection.getUserId(), e.getMessage());
        }
    }

    private void delete(CalendarEventLink link) {
        Optional<CalendarConnection> connection = connections.findByUserIdAndProvider(link.getUserId(), link.getProvider());
        if (connection.isEmpty()) {
            links.delete(link);
            return;
        }
        if (connection.get().getStatus() != CalendarConnectionStatus.CONNECTED
                || !connectionService.configured(link.getProvider())) {
            return;
        }
        CalendarApiClient client = connectionService.client(link.getProvider());
        CalendarProperties.Provider config = connectionService.config(link.getProvider());
        try {
            withToken(connection.get(), token -> {
                client.deleteEvent(config, token, link.getExternalEventId());
                return null;
            });
            links.delete(link);
        } catch (CalendarAccessRevokedException | CalendarProviderException e) {
            log.warn("Calendar {} event {} of {} not deleted: {}", link.getProvider(), link.getExternalEventId(),
                    link.getUserId(), e.getMessage());
        }
    }

    /** Runs the call with a valid token; when the API refuses it, refreshes once and retries. */
    private <T> T withToken(CalendarConnection connection, Function<String, T> call) {
        String token = connectionService.accessToken(connection);
        try {
            return call.apply(token);
        } catch (CalendarAccessRevokedException refused) {
            String refreshed = connectionService.refresh(connection);
            try {
                return call.apply(refreshed);
            } catch (CalendarAccessRevokedException again) {
                connectionService.markNeedsReconnect(connection, again);
                throw again;
            }
        }
    }

    private CalendarApiClient.EventDetails details(Application application, Interview interview) {
        String jobTitle;
        try {
            jobTitle = jobs.find(application.getJobId()).map(JobSummary::title).orElse(null);
        } catch (ApiException e) {
            jobTitle = null;
        }
        Instant start = interview.getScheduledAt();
        int minutes = interview.getDurationMinutes() == null ? DEFAULT_MINUTES : interview.getDurationMinutes();
        String title = jobTitle == null ? "Entretien SmartRecruit" : "Entretien SmartRecruit – " + jobTitle;
        String description = "Entretien planifié avec SmartRecruit (" + modeLabel(interview.getMode()) + ").\n"
                + "Candidatures de l'offre : " + mail.link("/recruiter/jobs/" + application.getJobId() + "/candidates");
        String location = interview.heldInApp() ? mail.link("/interviews/" + application.getId())
                : interview.getLocation() != null ? interview.getLocation() : modeLabel(interview.getMode());
        return new CalendarApiClient.EventDetails(title, description, start, start.plus(Duration.ofMinutes(minutes)), location);
    }

    static String modeLabel(InterviewMode mode) {
        if (mode == null) {
            return "modalité à préciser";
        }
        return switch (mode) {
            case VIDEO -> "visioconférence";
            case ON_SITE -> "sur site";
            case PHONE -> "téléphone";
        };
    }
}
