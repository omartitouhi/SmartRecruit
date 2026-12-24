package com.smartrecruit.dashboard.messaging;

import com.smartrecruit.dashboard.dto.AuditEventRequest;
import com.smartrecruit.dashboard.service.AuditLogService;
import com.smartrecruit.dashboard.tracing.Spans;
import io.opentelemetry.api.trace.SpanKind;
import jakarta.validation.ConstraintViolationException;
import jakarta.validation.Validator;
import lombok.RequiredArgsConstructor;
import org.springframework.amqp.core.Message;
import org.springframework.amqp.core.MessageProperties;
import org.springframework.amqp.rabbit.annotation.RabbitListener;
import org.springframework.boot.autoconfigure.condition.ConditionalOnExpression;
import org.springframework.stereotype.Component;
import tools.jackson.databind.ObjectMapper;

import java.time.Instant;
import java.util.UUID;

/**
 * BE-OPS-13: the audit events of the other services, dated from when they happened even if they waited in the queue. A
 * message that fails three times goes to {@code dashboard-service.audit.dead}.
 */
@Component
@ConditionalOnExpression("!'${spring.rabbitmq.host:}'.isBlank()")
@RequiredArgsConstructor
public class AuditListener {

    private final AuditLogService auditLog;
    private final Validator validator;
    private final ObjectMapper json;

    @RabbitListener(queues = "dashboard-service.audit")
    public void onEvent(Message message) {
        MessageProperties properties = message.getMessageProperties();
        String traceparent = String.valueOf(properties.<Object>getHeader(Spans.HEADER));
        try (Spans.Current current = Spans.enter(Spans.start("receive audit.recorded", SpanKind.CONSUMER, traceparent))) {
            AuditEventRequest event = json.readValue(message.getBody(), AuditEventRequest.class);
            var errors = validator.validate(event);
            if (!errors.isEmpty()) {
                throw new ConstraintViolationException(errors);
            }
            auditLog.record(UUID.fromString(properties.getMessageId()),
                    Instant.parse(properties.<Object>getHeader("occurredAt").toString()), event);
        }
    }
}
