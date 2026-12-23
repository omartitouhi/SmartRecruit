package com.smartrecruit.application.service;

import com.smartrecruit.application.client.RecruiterSettingsClient.WeeklySlot;

import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.ZoneId;
import java.util.List;
import java.util.TreeSet;

/** Interview slots taken from the weekly availability of a recruiter (BE-COMP-09). */
final class InterviewSuggestions {

    static final int MAX = 10;
    static final int DAYS = 21;

    record Busy(Instant start, Instant end) {
    }

    private InterviewSuggestions() {
    }

    /** From tomorrow on, soonest first, one after the other within each weekly slot, none overlapping {@code busy}. */
    static List<Instant> of(List<WeeklySlot> weekly, List<Busy> busy, Duration length, ZoneId zone, Instant now) {
        TreeSet<Instant> found = new TreeSet<>();
        LocalDate day = LocalDate.ofInstant(now, zone).plusDays(1);
        for (int i = 0; i < DAYS && found.size() < MAX; i++, day = day.plusDays(1)) {
            for (WeeklySlot slot : weekly) {
                if (slot.day() != day.getDayOfWeek().getValue()) {
                    continue;
                }
                Instant close = day.atTime(LocalTime.parse(slot.end())).atZone(zone).toInstant();
                Instant start = day.atTime(LocalTime.parse(slot.start())).atZone(zone).toInstant();
                for (; !start.plus(length).isAfter(close); start = start.plus(length)) {
                    if (isFree(busy, start, start.plus(length))) {
                        found.add(start);
                    }
                }
            }
        }
        return found.stream().limit(MAX).toList();
    }

    private static boolean isFree(List<Busy> busy, Instant from, Instant to) {
        return busy.stream().noneMatch(b -> b.start().isBefore(to) && b.end().isAfter(from));
    }
}
