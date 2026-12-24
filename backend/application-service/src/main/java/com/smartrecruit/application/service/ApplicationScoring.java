package com.smartrecruit.application.service;

import com.smartrecruit.application.client.CandidateReadinessClient.CandidateLanguage;
import com.smartrecruit.application.client.CandidateReadinessClient.CandidateSkill;
import com.smartrecruit.application.dto.MatchScoreDto;
import com.smartrecruit.application.messaging.MessageBus;
import com.smartrecruit.application.repository.ApplicationRepository;
import com.smartrecruit.application.service.MatchScoreService.Inputs;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.scheduling.annotation.Async;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;

import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

/**
 * BE-MATCH-01: computes the match score of a freshly committed application off the request thread. BE-OPS-13: the request
 * waits in RabbitMQ until ai-service answers with {@link Scored}; without broker ai-service is called directly, and on
 * failure {@code matchScore} stays null. The application remains valid in every case.
 */
@Component
@RequiredArgsConstructor
@Slf4j
public class ApplicationScoring {

    /** Event {@code match.score-requested}. */
    public record ScoreRequested(UUID applicationId, @com.fasterxml.jackson.annotation.JsonUnwrapped Inputs inputs) {
    }

    /** Event {@code match.scored}: the request, as it was sent, and its score. */
    public record Scored(UUID applicationId, Inputs request, MatchScoreDto score) {
    }

    private final MatchScoreService matchScores;
    private final ApplicationRepository applications;
    private final TransactionTemplate transaction;
    private final MessageBus bus;

    @Async
    public void scoreInBackground(UUID applicationId, UUID candidateId, UUID jobId, Instant cvParsedAt, Instant jobUpdatedAt,
                                  List<CandidateSkill> skills, List<CandidateLanguage> languages) {
        try {
            Inputs inputs = Inputs.of(candidateId, jobId, cvParsedAt, jobUpdatedAt, skills, languages);
            Optional<MatchScoreDto> cached = matchScores.cached(inputs);
            if (cached.isPresent()) {
                save(applicationId, cached.get());
            } else if (!bus.publish("match.score-requested", new ScoreRequested(applicationId, inputs))) {
                save(applicationId, matchScores.scoreFor(candidateId, jobId, cvParsedAt, jobUpdatedAt, skills, languages));
            }
        } catch (RuntimeException e) {
            log.warn("Match score unavailable for application {}: {}", applicationId, e.getMessage());
        }
    }

    /** Answer of ai-service; receiving it twice changes nothing. Nothing is kept of an application erased meanwhile. */
    public void received(Scored scored) {
        if (!applications.existsById(scored.applicationId())) {
            return;
        }
        matchScores.remember(scored.request(), scored.score());
        save(scored.applicationId(), scored.score());
    }

    private void save(UUID applicationId, MatchScoreDto score) {
        transaction.executeWithoutResult(status ->
                applications.findById(applicationId).ifPresent(application -> application.setMatchScore(score)));
    }
}
