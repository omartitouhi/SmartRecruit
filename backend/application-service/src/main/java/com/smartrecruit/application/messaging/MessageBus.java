package com.smartrecruit.application.messaging;

import com.smartrecruit.application.tracing.Spans;
import lombok.extern.slf4j.Slf4j;
import org.slf4j.MDC;
import org.springframework.amqp.AmqpException;
import org.springframework.amqp.core.Message;
import org.springframework.amqp.core.MessageBuilder;
import org.springframework.amqp.core.MessageDeliveryMode;
import org.springframework.amqp.rabbit.core.RabbitTemplate;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import tools.jackson.databind.ObjectMapper;

import java.time.Clock;
import java.util.UUID;

/**
 * BE-OPS-13: publishes the events of this service on RabbitMQ, where they wait for the service that reads them. The
 * exchange and the queues belong to the broker ({@code deploy/rabbitmq/definitions.json}).
 */
@Slf4j
@Component
public class MessageBus {

    static final String EXCHANGE = "smartrecruit";
    private static final long CONFIRM_TIMEOUT_MS = 5000;

    private final RabbitTemplate rabbit;
    private final ObjectMapper json;
    private final Clock clock;
    private final boolean configured;

    public MessageBus(RabbitTemplate rabbit, ObjectMapper json, Clock clock, @Value("${spring.rabbitmq.host:}") String host) {
        this.rabbit = rabbit;
        this.json = json;
        this.clock = clock;
        this.configured = !host.isBlank();
    }

    /**
     * Blocks until the broker has the event on disk: call it off the request thread.
     *
     * @return false without broker, or when it did not confirm: the caller then calls the other service itself
     */
    public boolean publish(String event, Object body) {
        if (!configured) {
            return false;
        }
        Message message = MessageBuilder.withBody(json.writeValueAsBytes(body))
                .setContentType("application/json")
                .setDeliveryMode(MessageDeliveryMode.PERSISTENT)
                .setMessageId(UUID.randomUUID().toString())
                .setHeader("occurredAt", clock.instant().toString())
                .setHeader(Spans.HEADER, MDC.get(Spans.HEADER) == null ? "" : MDC.get(Spans.HEADER))
                .build();
        try {
            rabbit.invoke(channel -> {
                channel.send(EXCHANGE, event, message);
                channel.waitForConfirmsOrDie(CONFIRM_TIMEOUT_MS);
                return null;
            });
            return true;
        } catch (AmqpException e) {
            log.warn("Événement {} non publié sur RabbitMQ ({}), envoi direct", event, e.getClass().getSimpleName());
            return false;
        }
    }
}
