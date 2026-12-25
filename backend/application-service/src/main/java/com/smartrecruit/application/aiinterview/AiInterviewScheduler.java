package com.smartrecruit.application.aiinterview;

import lombok.RequiredArgsConstructor;
import org.springframework.context.annotation.Configuration;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.Scheduled;

/** Erases what is past its retention period, and prepares the notes ai-service could not (BE-AIINT-04, BE-AIINT-05). */
@Configuration
@EnableScheduling
@RequiredArgsConstructor
public class AiInterviewScheduler {

    private final AiInterviewService interviews;
    private final AiInterviewNotes notes;

    @Scheduled(initialDelayString = "5m", fixedDelayString = "1h")
    public void purge() {
        interviews.purge();
    }

    @Scheduled(initialDelayString = "2m", fixedDelayString = "10m")
    public void prepareMissingNotes() {
        notes.prepareMissing();
    }
}
