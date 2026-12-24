package com.smartrecruit.job.service;

import com.smartrecruit.job.client.AiJobAnalysisClient;
import com.smartrecruit.job.messaging.MessageBus;
import com.smartrecruit.job.model.JobSections;
import org.junit.jupiter.api.Test;
import org.springframework.web.client.ResourceAccessException;

import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.doNothing;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;

/** Reliability: an analysis requested while ai-service is down is not lost but retried once it is back. */
class JobAnalysisListenerTest {

    private final AiJobAnalysisClient ai = mock(AiJobAnalysisClient.class);
    private final MessageBus bus = mock(MessageBus.class);
    private final JobAnalysisListener listener = new JobAnalysisListener(ai, bus);
    private final JobAnalysisRequested event = new JobAnalysisRequested(UUID.randomUUID(), "Dev Java",
            new JobSections("Spring Boot et PostgreSQL", null, null));

    @Test
    void failedAnalysisIsRetriedUntilTheAiAnswers() {
        doThrow(new ResourceAccessException("ai-service down")).when(ai).analyze(event);
        listener.analyze(event);
        listener.retryPending();
        assertThat(listener.pendingCount()).isEqualTo(1);

        doNothing().when(ai).analyze(event);
        listener.retryPending();
        assertThat(listener.pendingCount()).isZero();

        listener.retryPending();
        verify(ai, times(3)).analyze(event);
    }

    /** BE-OPS-13: the queue of ai-service keeps the request; an older one kept in memory must not overwrite it later. */
    @Test
    void theBrokerReplacesTheRetries() {
        doThrow(new ResourceAccessException("ai-service down")).when(ai).analyze(event);
        listener.analyze(event);
        when(bus.publish(eq("job.analysis-requested"), any())).thenReturn(true);
        listener.analyze(new JobAnalysisRequested(event.jobId(), "Dev Java senior", event.sections()));
        assertThat(listener.pendingCount()).isZero();
        verify(ai, times(1)).analyze(any());
    }

    @Test
    void successfulAnalysisIsNotKept() {
        listener.analyze(event);
        assertThat(listener.pendingCount()).isZero();
    }
}
