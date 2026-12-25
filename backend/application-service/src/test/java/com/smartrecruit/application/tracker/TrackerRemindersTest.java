package com.smartrecruit.application.tracker;

import com.smartrecruit.application.service.ApplicationStatusMailer;
import com.smartrecruit.application.service.NotificationService;
import com.smartrecruit.application.tracker.TrackedApplication.Event;
import com.smartrecruit.application.tracker.TrackedApplication.EventType;
import com.smartrecruit.application.tracker.TrackedApplication.Status;
import org.junit.jupiter.api.Test;
import org.springframework.dao.OptimisticLockingFailureException;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.contains;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

/** BE-TRACK-04. */
class TrackerRemindersTest {

    private static final Instant NOW = Instant.parse("2027-01-10T08:00:00Z");

    private final TrackedApplicationRepository tracked = mock(TrackedApplicationRepository.class);
    private final NotificationService notifications = mock(NotificationService.class);
    private final ApplicationStatusMailer mailer = mock(ApplicationStatusMailer.class);
    private final TrackerReminders reminders =
            new TrackerReminders(tracked, notifications, mailer, Clock.fixed(NOW, ZoneOffset.UTC));

    private static TrackedApplication offer(Status status, LocalDate deadline, Event... events) {
        return TrackedApplication.builder().id(UUID.randomUUID()).candidateId(UUID.randomUUID()).title("Développeur").status(status)
                .deadline(deadline).events(List.of(events)).build();
    }

    private static Event event(String startsAt, Integer remindBefore) {
        return new Event(UUID.randomUUID(), EventType.INTERVIEW, "Entretien", Instant.parse(startsAt), 60, null, remindBefore);
    }

    private void due(TrackedApplication application, String nextReminderAt) {
        application.setNextReminderAt(Instant.parse(nextReminderAt));
        when(tracked.findTop200ByNextReminderAtLessThanEqualOrderByNextReminderAt(NOW)).thenReturn(List.of(application));
    }

    @Test
    void theNextReminderIsTheFirstStillToCome() {
        Event past = event("2027-01-10T09:00:00Z", 1440);
        Event silent = event("2027-01-10T10:00:00Z", null);
        Event tomorrow = event("2027-01-11T10:00:00Z", 60);
        assertThat(TrackerReminders.next(offer(Status.INTERVIEW, null, past, silent, tomorrow), NOW)).isEqualTo("2027-01-11T09:00:00Z");
        assertThat(TrackerReminders.next(offer(Status.INTERVIEW, null, past, silent), NOW)).isNull();
        assertThat(TrackerReminders.next(offer(Status.REJECTED, null, tomorrow), NOW)).isNull();
    }

    @Test
    void theDeadlineOnlyMattersBeforeTheApplicationIsSent() {
        LocalDate deadline = LocalDate.of(2027, 1, 20);
        assertThat(TrackerReminders.next(offer(Status.TO_APPLY, deadline), NOW)).isEqualTo("2027-01-19T08:00:00Z"); // 9:00 in Tunis
        assertThat(TrackerReminders.next(offer(Status.APPLIED, deadline), NOW)).isNull();
    }

    @Test
    void theCandidateIsToldInTheAppAndByEmail() {
        TrackedApplication application = offer(Status.TO_APPLY, LocalDate.of(2027, 1, 11), event("2027-01-12T10:00:00Z", 0));
        due(application, "2027-01-10T08:00:00Z");
        reminders.send();
        verify(notifications).notify(eq(application.getCandidateId()), eq("TRACKED_REMINDER"),
                contains("Dernier jour pour postuler : lundi 11 janvier"), eq("/candidate/tracker/" + application.getId()));
        verify(mailer).news(eq(application.getCandidateId()), eq("Rappel : Développeur"), contains("lundi 11 janvier"), any());
        assertThat(application.getNextReminderAt()).isEqualTo("2027-01-12T10:00:00Z");
    }

    @Test
    void whatIsOverIsNotRemindedAfterALongStop() {
        due(offer(Status.INTERVIEW, null, event("2027-01-09T10:00:00Z", 60)), "2027-01-09T09:00:00Z");
        reminders.send();
        verifyNoInteractions(notifications, mailer);
    }

    @Test
    void onlyOneInstanceTells() {
        due(offer(Status.INTERVIEW, null, event("2027-01-10T09:00:00Z", 60)), "2027-01-10T08:00:00Z");
        when(tracked.saveAndFlush(any())).thenThrow(new OptimisticLockingFailureException("changed"));
        reminders.send();
        verifyNoInteractions(notifications, mailer);
    }
}
