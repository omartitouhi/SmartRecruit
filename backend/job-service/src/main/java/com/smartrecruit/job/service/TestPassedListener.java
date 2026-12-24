package com.smartrecruit.job.service;

import com.smartrecruit.job.client.ApplicationCountsClient;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.scheduling.annotation.Async;
import org.springframework.stereotype.Component;
import org.springframework.transaction.event.TransactionalEventListener;
import org.springframework.web.client.RestClientException;

/** Tells application-service that a test was passed, once graded for good (BE-PIPE-04). Best effort: the score is kept anyway. */
@Slf4j
@Component
@RequiredArgsConstructor
public class TestPassedListener {

    private final ApplicationCountsClient applications;

    @Async
    @TransactionalEventListener
    public void onTestGraded(TestGraded event) {
        if (event.score() < event.minScore()) {
            return;
        }
        try {
            applications.testPassed(event.candidateId(), event.jobId());
        } catch (RestClientException e) {
            log.warn("Passed test of offer {} not reported: {}", event.jobId(), e.getMessage());
        }
    }
}
