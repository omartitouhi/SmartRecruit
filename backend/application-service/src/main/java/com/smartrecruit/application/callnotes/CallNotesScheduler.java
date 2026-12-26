package com.smartrecruit.application.callnotes;

import lombok.RequiredArgsConstructor;
import org.springframework.context.annotation.Configuration;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.Scheduled;

/** Erases what is past its retention period, and prepares the drafts nobody asked for (BE-NOTES-03, BE-NOTES-04). */
@Configuration
@EnableScheduling
@RequiredArgsConstructor
public class CallNotesScheduler {

    private final CallNotesService notes;
    private final CallNotesDrafts drafts;

    @Scheduled(initialDelayString = "5m", fixedDelayString = "1h")
    public void purge() {
        notes.purge();
    }

    @Scheduled(initialDelayString = "3m", fixedDelayString = "10m")
    public void prepareMissingDrafts() {
        drafts.prepareMissing();
    }
}
