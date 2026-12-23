package com.smartrecruit.application.service;

import com.smartrecruit.application.client.CandidateReadinessClient.CandidateLanguage;
import com.smartrecruit.application.client.CandidateReadinessClient.CandidateSkill;
import com.smartrecruit.application.dto.MatchScoreDto;
import com.smartrecruit.application.messaging.MessageBus;
import com.smartrecruit.application.messaging.ScoreListener;
import com.smartrecruit.application.model.Application;
import com.smartrecruit.application.repository.ApplicationRepository;
import com.smartrecruit.application.service.MatchScoreService.Inputs;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.amqp.core.Message;
import org.springframework.amqp.core.MessageBuilder;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/** BE-OPS-13: the score is asked through the broker, and its answer saved on the application. */
class ApplicationScoringTest {

    private static final Instant PARSED = Instant.parse("2026-12-20T08:00:00Z");
    private static final Instant UPDATED = Instant.parse("2026-12-21T08:00:00Z");

    private final MatchScoreService scores = mock(MatchScoreService.class);
    private final ApplicationRepository applications = mock(ApplicationRepository.class);
    private final MessageBus bus = mock(MessageBus.class);
    private final ApplicationScoring scoring = new ApplicationScoring(scores, applications,
            new TransactionTemplate(mock(PlatformTransactionManager.class)), bus);
    private final JsonMapper json = JsonMapper.builder().build();
    private final Application application = Application.builder().id(UUID.randomUUID()).build();
    private final UUID candidate = UUID.randomUUID();
    private final UUID job = UUID.randomUUID();

    @BeforeEach
    void setUp() {
        when(applications.findById(application.getId())).thenReturn(Optional.of(application));
        when(applications.existsById(application.getId())).thenReturn(true);
    }

    private void score() {
        scoring.scoreInBackground(application.getId(), candidate, job, PARSED, UPDATED,
                List.of(new CandidateSkill("Java", "EXPERT", 4), new CandidateSkill("Go", null, null)),
                List.of(new CandidateLanguage("Français", "C1")));
    }

    @Test
    void theRequestWaitsInTheBrokerAndTheAnswerIsSaved() {
        when(bus.publish(eq("match.score-requested"), any())).thenReturn(true);
        score();

        ArgumentCaptor<Object> sent = ArgumentCaptor.forClass(Object.class);
        verify(bus).publish(eq("match.score-requested"), sent.capture());
        JsonNode request = json.valueToTree(sent.getValue());
        assertThat(request.get("applicationId").asString()).isEqualTo(application.getId().toString());
        assertThat(request.get("cvId").asString()).isEqualTo(candidate.toString());
        assertThat(request.get("candidateSkills")).hasSize(1);
        assertThat(application.getMatchScore()).isNull();

        // ai-service sends the request back with its score
        String answer = "{\"applicationId\": \"%s\", \"request\": %s, \"score\": {\"score\": 72.5, \"criteria\": []}}"
                .formatted(application.getId(), request);
        Message message = MessageBuilder.withBody(answer.getBytes(StandardCharsets.UTF_8)).build();
        new ScoreListener(scoring, JsonMapper.builder().disable(tools.jackson.databind.DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES)
                .build()).onScore(message);
        assertThat(application.getMatchScore().getScore()).isEqualTo(72.5);
        ArgumentCaptor<Inputs> remembered = ArgumentCaptor.forClass(Inputs.class);
        verify(scores).remember(remembered.capture(), any());
        assertThat(remembered.getValue().cvParsedAt()).isEqualTo(PARSED);
        assertThat(remembered.getValue().candidateLanguages()).containsExactly(new CandidateLanguage("Français", "C1"));
    }

    @Test
    void theScoreOfAnErasedApplicationIsNotKept() {
        scoring.received(new ApplicationScoring.Scored(UUID.randomUUID(), new Inputs(candidate, job, PARSED, UPDATED, null, null),
                new MatchScoreDto(10, List.of())));
        verify(scores, never()).remember(any(), any());
    }

    @Test
    void withoutBrokerTheAiIsCalledDirectly() {
        when(scores.scoreFor(any(), any(), any(), any(), any(), any())).thenReturn(new MatchScoreDto(40, List.of()));
        score();
        assertThat(application.getMatchScore().getScore()).isEqualTo(40);
    }

    @Test
    void aKnownScoreIsNotAskedAgain() {
        when(scores.cached(any())).thenReturn(Optional.of(new MatchScoreDto(55, List.of())));
        score();
        assertThat(application.getMatchScore().getScore()).isEqualTo(55);
        verify(bus, never()).publish(any(), any());
    }
}
