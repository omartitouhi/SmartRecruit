package com.smartrecruit.application.mentoring;

import com.smartrecruit.application.service.NotificationService;
import lombok.RequiredArgsConstructor;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;

/** Reminds both sides an hour before a session (BE-MENT-02) and forgets the slots nobody booked. */
@Component
@RequiredArgsConstructor
public class MentoringScheduler {

    static final Duration REMIND_BEFORE = Duration.ofHours(1);

    private final MentoringSessionRepository sessions;
    private final NotificationService notifications;
    private final Clock clock;

    @Scheduled(initialDelayString = "1m", fixedDelayString = "1m")
    @Transactional
    public void remind() {
        Instant now = clock.instant();
        for (MentoringSession session : sessions
                .findTop200ByCandidateIdIsNotNullAndCancelledAtIsNullAndRemindedFalseAndStartsAtBetween(now, now.plus(REMIND_BEFORE))) {
            if (sessions.markReminded(session.getId()) == 1) {
                String link = "/mentoring/" + session.getId();
                String text = "Votre séance de mentorat commence dans moins d'une heure";
                notifications.notify(session.getCandidateId(), "MENTORING_REMINDER", text, link);
                notifications.notify(session.getMentorId(), "MENTORING_REMINDER", text, link);
            }
        }
    }

    @Scheduled(initialDelayString = "10m", fixedDelayString = "24h")
    @Transactional
    public void purge() {
        sessions.deleteUnusedBefore(clock.instant().minus(Duration.ofDays(1)));
    }
}
