package com.smartrecruit.application.messaging;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.slf4j.MDC;
import org.springframework.amqp.AmqpConnectException;
import org.springframework.amqp.core.Message;
import org.springframework.amqp.core.MessageDeliveryMode;
import org.springframework.amqp.rabbit.core.RabbitOperations;
import org.springframework.amqp.rabbit.core.RabbitTemplate;
import tools.jackson.databind.json.JsonMapper;

import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

/** BE-OPS-13. */
class MessageBusTest {

    private static final Instant NOW = Instant.parse("2026-12-24T08:00:00Z");

    private final RabbitTemplate rabbit = mock(RabbitTemplate.class);
    private final RabbitOperations channel = mock(RabbitOperations.class);

    private MessageBus bus(String host) {
        when(rabbit.invoke(any())).thenAnswer(call -> call.<RabbitOperations.OperationsCallback<?>>getArgument(0).doInRabbit(channel));
        return new MessageBus(rabbit, JsonMapper.builder().build(), Clock.fixed(NOW, ZoneOffset.UTC), host);
    }

    @AfterEach
    void clearTrace() {
        MDC.clear();
    }

    @Test
    void anEventIsPersistentIdentifiedAndConfirmed() {
        MDC.put("traceparent", "abc");
        assertThat(bus("rabbitmq").publish("some.event", Map.of("a", 1))).isTrue();

        ArgumentCaptor<Message> sent = ArgumentCaptor.forClass(Message.class);
        verify(channel).send(eq("smartrecruit"), eq("some.event"), sent.capture());
        verify(channel).waitForConfirmsOrDie(anyLong());
        assertThat(new String(sent.getValue().getBody(), StandardCharsets.UTF_8)).isEqualTo("{\"a\":1}");
        var properties = sent.getValue().getMessageProperties();
        assertThat(properties.getDeliveryMode()).isEqualTo(MessageDeliveryMode.PERSISTENT);
        assertThat(properties.getMessageId()).isNotBlank();
        assertThat(properties.<String>getHeader("occurredAt")).isEqualTo(NOW.toString());
        assertThat(properties.<String>getHeader("traceparent")).isEqualTo("abc");
    }

    @Test
    void withoutConfirmationTheCallerIsTold() {
        MessageBus bus = bus("rabbitmq");
        doThrow(new AmqpConnectException(new java.net.ConnectException("refused"))).when(channel).waitForConfirmsOrDie(anyLong());
        assertThat(bus.publish("some.event", Map.of())).isFalse();
    }

    @Test
    void withoutBrokerNothingIsTried() {
        MessageBus bus = new MessageBus(rabbit, JsonMapper.builder().build(), Clock.systemUTC(), "");
        assertThat(bus.publish("some.event", Map.of())).isFalse();
        verifyNoInteractions(rabbit);
    }
}
