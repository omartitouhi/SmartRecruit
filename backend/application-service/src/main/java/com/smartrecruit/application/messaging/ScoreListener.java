package com.smartrecruit.application.messaging;

import com.smartrecruit.application.service.ApplicationScoring;
import com.smartrecruit.application.tracing.Spans;
import io.opentelemetry.api.trace.SpanKind;
import lombok.RequiredArgsConstructor;
import org.springframework.amqp.core.Message;
import org.springframework.amqp.rabbit.annotation.RabbitListener;
import org.springframework.boot.autoconfigure.condition.ConditionalOnExpression;
import org.springframework.stereotype.Component;
import tools.jackson.databind.ObjectMapper;

/** BE-OPS-13: scores computed by ai-service. A message that fails three times goes to {@code application-service.scores.dead}. */
@Component
@ConditionalOnExpression("!'${spring.rabbitmq.host:}'.isBlank()")
@RequiredArgsConstructor
public class ScoreListener {

    private final ApplicationScoring scoring;
    private final ObjectMapper json;

    @RabbitListener(queues = "application-service.scores")
    public void onScore(Message message) {
        String traceparent = String.valueOf(message.getMessageProperties().<Object>getHeader(Spans.HEADER));
        try (Spans.Current current = Spans.enter(Spans.start("receive match.scored", SpanKind.CONSUMER, traceparent))) {
            scoring.received(json.readValue(message.getBody(), ApplicationScoring.Scored.class));
        }
    }
}
