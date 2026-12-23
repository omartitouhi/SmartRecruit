package com.smartrecruit.application.room;

import lombok.RequiredArgsConstructor;
import org.springframework.context.annotation.Configuration;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.Scheduled;

/** Erases what is left of the calls of the day before (BE-INT-05). */
@Configuration
@EnableScheduling
@RequiredArgsConstructor
public class RoomPurgeScheduler {

    private final InterviewRoomService rooms;

    @Scheduled(initialDelayString = "5m", fixedDelayString = "1h")
    public void purge() {
        rooms.purge();
    }
}
