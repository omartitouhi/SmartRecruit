package com.smartrecruit.application.aiinterview;

import com.smartrecruit.application.aiinterview.AiInterview.Exchange;
import com.smartrecruit.application.aiinterview.AiInterview.Mode;
import com.smartrecruit.application.aiinterview.AiInterview.Notes;
import com.smartrecruit.application.aiinterview.AiInterview.Status;
import com.smartrecruit.application.client.AiInterviewClient;
import com.smartrecruit.application.client.AiInterviewClient.Topic;
import com.smartrecruit.application.client.AiInterviewClient.Turn;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.dao.OptimisticLockingFailureException;
import org.springframework.scheduling.annotation.Async;
import org.springframework.stereotype.Component;

import java.time.Clock;
import java.time.Duration;
import java.util.List;
import java.util.UUID;
import java.util.stream.IntStream;

/** BE-AIINT-05: notes of the AI on each criterion, prepared once the interview is over. */
@Slf4j
@Component
@RequiredArgsConstructor
public class AiInterviewNotes {

    /** Longer than the slowest preparation: an interview still without notes then has nobody working on it. */
    private static final Duration RETRY_AFTER = Duration.ofMinutes(10);

    private final AiInterviewRepository interviews;
    private final AiInterviewClient ai;
    private final Clock clock;

    @Async
    public void prepare(UUID applicationId) {
        prepareNow(applicationId);
    }

    /** ai-service was down at the end of an interview. */
    void prepareMissing() {
        interviews.withoutNotes(Status.COMPLETED, Mode.AI, clock.instant().minus(RETRY_AFTER))
                .forEach(interview -> prepareNow(interview.getApplicationId()));
    }

    private void prepareNow(UUID applicationId) {
        AiInterview read = interviews.findById(applicationId).orElse(null);
        if (read == null || !waiting(read)) {
            return;
        }
        List<Exchange> exchanges = read.getExchanges();
        List<Topic> topics = IntStream.range(0, read.getQuestions().size())
                .mapToObj(at -> new Topic(read.getQuestions().get(at).criterion(), exchanges.stream().filter(exchange -> exchange.question() == at)
                        .map(exchange -> new Turn(exchange.text(), exchange.answer(), exchange.followUp())).toList())).toList();
        ai.notes(read.getJobTitle(), topics).ifPresent(found -> interviews.findById(applicationId)
                // The candidate may have taken back their agreement meanwhile.
                .filter(now -> waiting(now) && now.getLockVersion().equals(read.getLockVersion())).ifPresent(interview -> {
                    interview.setNotes(new Notes(found.criteria(), found.engine(), clock.instant()));
                    try {
                        interviews.saveAndFlush(interview);
                    } catch (OptimisticLockingFailureException e) {
                        log.info("Notes de l'entretien {} écartées : il a changé entre-temps", applicationId);
                    }
                }));
    }

    private static boolean waiting(AiInterview interview) {
        return interview.getStatus() == Status.COMPLETED && interview.getMode() == Mode.AI && interview.getNotes() == null;
    }
}
