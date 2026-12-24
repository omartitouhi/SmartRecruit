package com.smartrecruit.dashboard.messaging;

import com.smartrecruit.dashboard.model.AuditLogEntry;
import com.smartrecruit.dashboard.repository.AuditLogRepository;
import com.smartrecruit.dashboard.service.AuditLogService;
import jakarta.validation.ConstraintViolationException;
import jakarta.validation.Validator;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.amqp.core.Message;
import org.springframework.amqp.core.MessageBuilder;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.ApplicationContext;
import tools.jackson.databind.ObjectMapper;

import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** BE-OPS-13, without broker: the queue itself is exercised by backend/e2e. */
@SpringBootTest
class AuditListenerTest {

    private static final Instant YESTERDAY = Instant.parse("2026-12-23T08:00:00Z");

    @Autowired
    private AuditLogService service;
    @Autowired
    private AuditLogRepository repository;
    @Autowired
    private Validator validator;
    @Autowired
    private ObjectMapper json;
    @Autowired
    private ApplicationContext context;

    @BeforeEach
    void setUp() {
        repository.deleteAll();
    }

    private static Message message(String action) {
        String body = """
                {"actorId": "%s", "action": "%s", "resourceType": "CANDIDATE", "resourceId": "%s"}
                """.formatted(UUID.randomUUID(), action, UUID.randomUUID());
        return MessageBuilder.withBody(body.getBytes(StandardCharsets.UTF_8)).setMessageId(UUID.randomUUID().toString())
                .setHeader("occurredAt", YESTERDAY.toString()).build();
    }

    @Test
    void anEventReceivedTwiceIsRecordedOnceAtTheTimeItHappened() {
        AuditListener listener = new AuditListener(service, validator, json);
        Message message = message("CV_VIEWED");
        listener.onEvent(message);
        listener.onEvent(message);

        assertThat(repository.findAll()).singleElement().satisfies((AuditLogEntry entry) -> {
            assertThat(entry.getAction()).isEqualTo("CV_VIEWED");
            assertThat(entry.getTimestamp()).isEqualTo(YESTERDAY);
        });
    }

    @Test
    void anInvalidEventIsRefused() {
        AuditListener listener = new AuditListener(service, validator, json);
        assertThatThrownBy(() -> listener.onEvent(message("pas un code"))).isInstanceOf(ConstraintViolationException.class);
        assertThat(repository.count()).isZero();
    }

    @Test
    void nothingListensWithoutBroker() {
        assertThat(context.getBeansOfType(AuditListener.class)).isEmpty();
    }
}
