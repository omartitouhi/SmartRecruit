package com.smartrecruit.application.dto;

import com.smartrecruit.application.model.ApplicationSource;
import com.smartrecruit.application.model.ApplicationStatus;

import java.time.DayOfWeek;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.time.temporal.TemporalAdjusters;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.EnumMap;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.OptionalDouble;
import java.util.TreeMap;
import java.util.UUID;

/**
 * BE-DASH-06: the applications made between two days (inclusive, UTC), over time, by step and by source.
 *
 * @param previousReceived applications made in the period of the same length just before
 */
public record TrendStats(LocalDate from, LocalDate to, Unit unit, long received, long previousReceived,
                         List<Point> points, List<StepTime> steps, List<SourceResult> sources) {

    private static final int DAYS_BY_DAY = 14;
    private static final int DAYS_BY_WEEK = 184;
    private static final double SECONDS_PER_DAY = 86_400d;
    private static final List<ApplicationStatus> STEPS = List.of(ApplicationStatus.RECEIVED, ApplicationStatus.IN_REVIEW,
            ApplicationStatus.INTERVIEW);

    public enum Unit { DAY, WEEK, MONTH }

    /** {@code start}: the day, the Monday or the first of the month. */
    public record Point(LocalDate start, long received) {
    }

    /** Mean days spent in a step by the applications that left it; null when none did. */
    public record StepTime(ApplicationStatus status, Double averageDays, long left) {
    }

    /** {@code source} is null for the applications made before it was recorded. */
    public record SourceResult(ApplicationSource source, long received, long interviews, long hired, Double averageScore) {
    }

    /** An application of the period; {@code score} null when it is not computed. */
    public record Row(UUID id, Instant appliedAt, ApplicationSource source, ApplicationStatus status, Double score) {
    }

    /** An entry of the history of an application. */
    public record Change(UUID id, ApplicationStatus status, Instant at) {
    }

    /** @param changes in the order of each history */
    public static TrendStats of(LocalDate from, LocalDate to, List<Row> rows, List<Change> changes, long previousReceived) {
        Unit unit = unitOf(from, to);
        Map<UUID, List<Change>> histories = new HashMap<>();
        changes.forEach(change -> histories.computeIfAbsent(change.id(), id -> new ArrayList<>()).add(change));
        return new TrendStats(from, to, unit, rows.size(), previousReceived, points(from, to, unit, rows), steps(histories),
                sources(rows, histories));
    }

    private static Unit unitOf(LocalDate from, LocalDate to) {
        long days = ChronoUnit.DAYS.between(from, to) + 1;
        return days <= DAYS_BY_DAY ? Unit.DAY : days <= DAYS_BY_WEEK ? Unit.WEEK : Unit.MONTH;
    }

    private static LocalDate startOf(LocalDate day, Unit unit) {
        return switch (unit) {
            case DAY -> day;
            case WEEK -> day.with(TemporalAdjusters.previousOrSame(DayOfWeek.MONDAY));
            case MONTH -> day.withDayOfMonth(1);
        };
    }

    /** Every day, week or month of the period, 0 for those without any application. */
    private static List<Point> points(LocalDate from, LocalDate to, Unit unit, List<Row> rows) {
        Map<LocalDate, Long> counts = new TreeMap<>();
        for (LocalDate start = startOf(from, unit); !start.isAfter(to); start = switch (unit) {
            case DAY -> start.plusDays(1);
            case WEEK -> start.plusWeeks(1);
            case MONTH -> start.plusMonths(1);
        }) {
            counts.put(start, 0L);
        }
        rows.forEach(row -> counts.merge(startOf(row.appliedAt().atZone(ZoneOffset.UTC).toLocalDate(), unit), 1L, Long::sum));
        return counts.entrySet().stream().map(count -> new Point(count.getKey(), count.getValue())).toList();
    }

    /** Moves between two stages of the same status do not end the step. */
    private static List<StepTime> steps(Map<UUID, List<Change>> histories) {
        Map<ApplicationStatus, List<Double>> days = new EnumMap<>(ApplicationStatus.class);
        for (List<Change> history : histories.values()) {
            Change entered = null;
            for (Change change : history) {
                if (change.at() == null || entered != null && entered.status() == change.status()) {
                    continue;
                }
                if (entered != null) {
                    days.computeIfAbsent(entered.status(), status -> new ArrayList<>())
                            .add(Duration.between(entered.at(), change.at()).toSeconds() / SECONDS_PER_DAY);
                }
                entered = change;
            }
        }
        return STEPS.stream().map(status -> {
            List<Double> spent = days.getOrDefault(status, List.of());
            return new StepTime(status, average(spent), spent.size());
        }).toList();
    }

    /** The sources that brought at least one application, the largest first. */
    private static List<SourceResult> sources(List<Row> rows, Map<UUID, List<Change>> histories) {
        Map<ApplicationSource, List<Row>> bySource = new HashMap<>();
        rows.forEach(row -> bySource.computeIfAbsent(row.source(), source -> new ArrayList<>()).add(row));
        return bySource.entrySet().stream().map(entry -> {
            List<Row> made = entry.getValue();
            long interviews = made.stream().filter(row -> row.status() == ApplicationStatus.INTERVIEW
                    || histories.getOrDefault(row.id(), List.of()).stream().anyMatch(change -> change.status() == ApplicationStatus.INTERVIEW)).count();
            long hired = made.stream().filter(row -> row.status() == ApplicationStatus.ACCEPTED).count();
            return new SourceResult(entry.getKey(), made.size(), interviews, hired,
                    average(made.stream().map(Row::score).filter(Objects::nonNull).toList()));
        }).sorted(Comparator.comparingLong(SourceResult::received).reversed()
                .thenComparing(result -> result.source() == null ? "" : result.source().name())).toList();
    }

    private static Double average(List<Double> values) {
        OptionalDouble average = values.stream().mapToDouble(Double::doubleValue).average();
        return average.isPresent() ? Math.round(average.getAsDouble() * 10) / 10d : null;
    }
}
