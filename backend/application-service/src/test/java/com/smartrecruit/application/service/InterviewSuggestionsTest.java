package com.smartrecruit.application.service;

import com.smartrecruit.application.client.RecruiterSettingsClient.WeeklySlot;
import com.smartrecruit.application.service.InterviewSuggestions.Busy;
import org.junit.jupiter.api.Test;

import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.util.List;
import java.util.stream.IntStream;
import java.util.stream.Stream;

import static org.assertj.core.api.Assertions.assertThat;

/** BE-COMP-09. 2026-03-23 is a Monday; summer time starts in Paris on Sunday the 29th. */
class InterviewSuggestionsTest {

    private static final ZoneId PARIS = ZoneId.of("Europe/Paris");
    private static final Instant MONDAY = Instant.parse("2026-03-23T08:00:00Z");

    private static List<Instant> suggest(List<WeeklySlot> weekly, Busy... busy) {
        return InterviewSuggestions.of(weekly, List.of(busy), Duration.ofHours(1), PARIS, MONDAY);
    }

    @Test
    void neverTodayAndTheLocalTimeSurvivesTheChangeOfHour() {
        assertThat(suggest(List.of(new WeeklySlot(1, "09:00", "10:00")))).containsExactly(
                Instant.parse("2026-03-30T07:00:00Z"), Instant.parse("2026-04-06T07:00:00Z"), Instant.parse("2026-04-13T07:00:00Z"));
        assertThat(suggest(List.of(new WeeklySlot(2, "09:00", "10:00"))).getFirst()).isEqualTo(Instant.parse("2026-03-24T08:00:00Z"));
    }

    @Test
    void slotsFollowEachOtherAndMustFitEntirely() {
        assertThat(suggest(List.of(new WeeklySlot(2, "09:00", "11:30"))).subList(0, 3)).containsExactly(
                Instant.parse("2026-03-24T08:00:00Z"), Instant.parse("2026-03-24T09:00:00Z"), Instant.parse("2026-03-31T07:00:00Z"));
        assertThat(suggest(List.of(new WeeklySlot(2, "09:00", "09:30")))).isEmpty();
    }

    @Test
    void busyTimesAreSkippedButNotTheirNeighbours() {
        Busy half = new Busy(Instant.parse("2026-03-24T09:30:00Z"), Instant.parse("2026-03-24T10:00:00Z"));

        assertThat(suggest(List.of(new WeeklySlot(2, "09:00", "12:00")), half).subList(0, 2)).containsExactly(
                Instant.parse("2026-03-24T08:00:00Z"), Instant.parse("2026-03-24T10:00:00Z"));
    }

    @Test
    void tenAtMostSoonestFirstWithoutDuplicates() {
        List<WeeklySlot> everyDay = IntStream.rangeClosed(1, 7).boxed().flatMap(day -> Stream.of(new WeeklySlot(day, "14:00", "16:00"),
                new WeeklySlot(day, "09:00", "10:00"), new WeeklySlot(day, "09:00", "10:00"))).toList();

        List<Instant> found = suggest(everyDay);

        assertThat(found).hasSize(InterviewSuggestions.MAX).isSorted().doesNotHaveDuplicates();
        assertThat(found.getFirst()).isEqualTo(Instant.parse("2026-03-24T08:00:00Z"));
    }

    @Test
    void withoutAvailabilityNothingIsSuggested() {
        assertThat(suggest(List.of())).isEmpty();
    }
}
