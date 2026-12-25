package com.smartrecruit.application.tracker;

import com.smartrecruit.application.service.ApplicationStatusMailer;
import com.smartrecruit.application.service.NotificationService;
import com.smartrecruit.application.tracker.TrackedApplication.Event;
import com.smartrecruit.application.tracker.TrackedApplication.ReceivedOffer;
import com.smartrecruit.application.tracker.TrackedApplication.Status;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.dao.OptimisticLockingFailureException;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Objects;
import java.util.Locale;
import java.util.stream.Stream;

/**
 * Reminds candidates of the dates they put on an offer, and of the last day to apply (BE-TRACK-04), in the app and by email.
 * The next reminder of each offer is stored, so that a run reads only the offers that are due.
 */
@Slf4j
@Component
@RequiredArgsConstructor
public class TrackerReminders {

    static final String TYPE = "TRACKED_REMINDER";
    /** Candidates have no time zone of their own yet. */
    private static final ZoneId ZONE = ZoneId.of("Africa/Tunis");
    private static final LocalTime DEADLINE_HOUR = LocalTime.of(9, 0);
    private static final DateTimeFormatter TIME = DateTimeFormatter.ofPattern("EEEE d MMMM 'à' HH:mm", Locale.FRENCH);
    private static final DateTimeFormatter DAY = DateTimeFormatter.ofPattern("EEEE d MMMM", Locale.FRENCH);
    /** Column of the notifications. */
    private static final int MAX_SENTENCE = 500;
    /** After a long stop of the service, a reminder of what is already over only confuses. */
    private static final Duration TOO_LATE = Duration.ofHours(1);

    private final TrackedApplicationRepository tracked;
    private final NotificationService notifications;
    private final ApplicationStatusMailer mailer;
    private final Clock clock;

    /** @param over when the reminder no longer makes sense */
    record Reminder(Instant at, Instant over, String sentence) {

        Reminder {
            // Compared with a stored date, which keeps microseconds only.
            at = at.truncatedTo(ChronoUnit.SECONDS);
            sentence = sentence.length() > MAX_SENTENCE ? sentence.substring(0, MAX_SENTENCE - 1) + "…" : sentence;
        }
    }

    @Scheduled(initialDelayString = "1m", fixedDelayString = "1m")
    public void send() {
        Instant now = clock.instant();
        for (TrackedApplication application : tracked.findTop200ByNextReminderAtLessThanEqualOrderByNextReminderAt(now)) {
            List<Reminder> due = of(application)
                    .filter(r -> !r.at().isBefore(application.getNextReminderAt()) && !r.at().isAfter(now) && r.over().isAfter(now)).toList();
            application.setNextReminderAt(next(application, now));
            try {
                // Saved first: with two instances, or a change by the candidate, only one of them tells.
                tracked.saveAndFlush(application);
            } catch (OptimisticLockingFailureException e) {
                log.debug("Rappel de {} laissé au prochain passage", application.getId());
                continue;
            }
            String link = "/candidate/tracker/" + application.getId();
            for (Reminder reminder : due) {
                notifications.notify(application.getCandidateId(), TYPE, reminder.sentence(), link);
                mailer.news(application.getCandidateId(), "Rappel : " + application.getTitle(), reminder.sentence(), link);
            }
        }
    }

    /** First reminder still to come; null without any. */
    static Instant next(TrackedApplication application, Instant now) {
        return of(application).map(Reminder::at).filter(at -> at.isAfter(now)).min(Instant::compareTo).orElse(null);
    }

    private static Stream<Reminder> of(TrackedApplication application) {
        Status status = application.getStatus();
        if (status == Status.REJECTED || status == Status.WITHDRAWN) {
            return Stream.empty();
        }
        String offer = "« " + application.getTitle() + " »"
                + (application.getCompany() == null ? "" : " chez " + application.getCompany());
        Stream<Reminder> dates = application.getEvents().stream().filter(event -> event.remindBefore() != null)
                .map(event -> new Reminder(event.startsAt().minus(Duration.ofMinutes(event.remindBefore())),
                        event.startsAt().plus(TOO_LATE), sentence(event, offer)));
        return Stream.concat(dates, Stream.of(deadline(application, offer), answer(application, offer)).filter(Objects::nonNull));
    }

    private static String sentence(Event event, String offer) {
        return "%s, %s (heure de Tunis), pour l'offre %s".formatted(event.title(), TIME.format(event.startsAt().atZone(ZONE)), offer);
    }

    /** While the application is not sent. */
    private static Reminder deadline(TrackedApplication application, String offer) {
        if (application.getDeadline() == null || application.getStatus() != Status.TO_APPLY) {
            return null;
        }
        return lastDay("Dernier jour pour postuler", application.getDeadline(), offer);
    }

    /** While the offer received is waiting for an answer. */
    private static Reminder answer(TrackedApplication application, String offer) {
        ReceivedOffer received = application.getReceivedOffer();
        if (received == null || received.answerBy() == null || application.getStatus() != Status.OFFER) {
            return null;
        }
        return lastDay("Dernier jour pour répondre", received.answerBy(), offer);
    }

    /** The day before, in the morning. */
    private static Reminder lastDay(String what, LocalDate day, String offer) {
        return new Reminder(day.minusDays(1).atTime(DEADLINE_HOUR).atZone(ZONE).toInstant(), day.plusDays(1).atStartOfDay(ZONE).toInstant(),
                what + " : " + DAY.format(day) + ", pour l'offre " + offer);
    }
}
