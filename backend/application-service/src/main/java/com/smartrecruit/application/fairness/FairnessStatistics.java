package com.smartrecruit.application.fairness;

import com.smartrecruit.application.client.CandidateGroupsClient.CandidateGroup;
import com.smartrecruit.application.dto.MatchScoreDto;
import com.smartrecruit.application.fairness.FairnessReport.Dimension;
import com.smartrecruit.application.fairness.FairnessReport.Engine;
import com.smartrecruit.application.fairness.FairnessReport.Gap;
import com.smartrecruit.application.fairness.FairnessReport.Group;
import com.smartrecruit.application.fairness.FairnessReport.Level;
import com.smartrecruit.application.fairness.FairnessReport.Measure;
import com.smartrecruit.application.model.ApplicationStatus;

import java.text.Normalizer;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collection;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;

/**
 * Computation of the {@link FairnessReport}. A gap is large when a rate is under 80 % of the best group's (the "four-fifths
 * rule" used against discrimination in hiring) or an average score is 10 points behind. It is an ALERT when both groups have
 * at least 20 candidates and the difference is statistically significant (5 %), else something to WATCH.
 */
final class FairnessStatistics {

    static final int MIN_GROUP = 5;
    static final int MIN_FOR_ALERT = 20;
    static final double MIN_RATIO = 0.8;
    static final double SCORE_GAP = 10;
    /** Two-sided 5 % threshold of the normal distribution. */
    private static final double SIGNIFICANT = 1.96;

    private static final List<String> EDUCATION_ORDER = List.of("BAC", "BAC_2", "BAC_3", "BAC_5", "BAC_8");
    private static final List<String> EXPERIENCE_ORDER = List.of("UNDER_2", "FROM_2_TO_5", "FROM_5_TO_8", "OVER_8");

    private FairnessStatistics() {
    }

    /** An application that was not withdrawn; {@code interviewed}: it reached an interview, whatever came next. */
    record Row(UUID candidateId, ApplicationStatus status, boolean interviewed, MatchScoreDto score) {

        boolean decided() {
            return status == ApplicationStatus.ACCEPTED || status == ApplicationStatus.REJECTED;
        }
    }

    /** Values of a measure in one group: 0/1 for a rate, 0..100 for a score. */
    private record Sample(String group, double[] values, long candidates) {

        double mean() {
            return Arrays.stream(values).average().orElse(0);
        }

        /** Variance of the mean. */
        double error() {
            double mean = mean();
            return Arrays.stream(values).map(v -> (v - mean) * (v - mean)).sum() / (values.length - 1) / values.length;
        }
    }

    static List<Dimension> dimensions(List<Row> rows, Map<UUID, CandidateGroup> groups) {
        return List.of(
                dimension("EDUCATION", true, rows, groups, CandidateGroup::education, inOrder(EDUCATION_ORDER)),
                dimension("LOCATION", false, rows, groups, CandidateGroup::location,
                        Comparator.comparingInt((Group g) -> -g.applications()).thenComparing(Group::key)),
                dimension("EXPERIENCE", true, rows, groups, CandidateGroup::experience, inOrder(EXPERIENCE_ORDER)));
    }

    private static Comparator<Group> inOrder(List<String> keys) {
        return Comparator.comparingInt(group -> keys.indexOf(group.key()));
    }

    private static Dimension dimension(String key, boolean usedByScore, List<Row> rows, Map<UUID, CandidateGroup> groups,
                                       Function<CandidateGroup, String> band, Comparator<Group> order) {
        Map<String, List<Row>> byBand = new LinkedHashMap<>();
        Map<String, Map<String, Long>> spellings = new LinkedHashMap<>();
        int unknown = 0;
        for (Row row : rows) {
            CandidateGroup group = groups.get(row.candidateId());
            String value = group == null ? null : band.apply(group);
            if (value == null) {
                unknown++;
                continue;
            }
            // "Ben Arous", "ben-arous" and "Béja", "Beja" are the same cities.
            String normalized = Normalizer.normalize(value, Normalizer.Form.NFD).replaceAll("\\p{M}", "")
                    .toLowerCase(Locale.ROOT).replace('-', ' ');
            byBand.computeIfAbsent(normalized, k -> new ArrayList<>()).add(row);
            spellings.computeIfAbsent(normalized, k -> new LinkedHashMap<>()).merge(value, 1L, Long::sum);
        }
        Map<String, List<Row>> shown = new LinkedHashMap<>();
        int hidden = 0;
        for (Map.Entry<String, List<Row>> entry : byBand.entrySet()) {
            if (candidates(entry.getValue()) < MIN_GROUP) {
                hidden += entry.getValue().size();
            } else {
                String label = spellings.get(entry.getKey()).entrySet().stream().max(Map.Entry.comparingByValue()).orElseThrow().getKey();
                shown.put(label, entry.getValue());
            }
        }
        Map<Measure, List<Sample>> samples = new LinkedHashMap<>();
        for (Measure measure : Measure.values()) {
            samples.put(measure, shown.entrySet().stream().map(e -> sample(measure, e.getKey(), e.getValue()))
                    .filter(sample -> sample.candidates() >= MIN_GROUP).toList());
        }
        List<Group> result = shown.entrySet().stream().map(e -> new Group(e.getKey(), e.getValue().size(),
                        (int) candidates(e.getValue()), shownValue(Measure.SCORE, samples, e.getKey()),
                        shownValue(Measure.INTERVIEW, samples, e.getKey()), shownValue(Measure.ACCEPTANCE, samples, e.getKey())))
                .sorted(order).toList();
        List<Gap> gaps = samples.entrySet().stream().flatMap(e -> gaps(e.getKey(), e.getValue()).stream())
                .sorted(Comparator.comparing(Gap::level).reversed()).toList();
        return new Dimension(key, usedByScore, result, hidden, unknown, gaps);
    }

    private static long candidates(Collection<Row> rows) {
        return rows.stream().map(Row::candidateId).distinct().count();
    }

    private static Sample sample(Measure measure, String group, List<Row> rows) {
        List<Row> counted = rows.stream().filter(row -> switch (measure) {
            case SCORE -> row.score() != null;
            case INTERVIEW -> true;
            case ACCEPTANCE -> row.decided();
        }).toList();
        double[] values = counted.stream().mapToDouble(row -> switch (measure) {
            case SCORE -> row.score().getScore();
            case INTERVIEW -> row.interviewed() ? 1 : 0;
            case ACCEPTANCE -> row.status() == ApplicationStatus.ACCEPTED ? 1 : 0;
        }).toArray();
        return new Sample(group, values, candidates(counted));
    }

    private static Double shownValue(Measure measure, Map<Measure, List<Sample>> samples, String group) {
        return samples.get(measure).stream().filter(sample -> sample.group().equals(group)).findFirst()
                .map(sample -> shown(measure, sample.mean())).orElse(null);
    }

    /** Points for a score, % for a rate, one decimal. */
    private static double shown(Measure measure, double value) {
        return round(measure == Measure.SCORE ? value : value * 100);
    }

    static double round(double value) {
        return Math.round(value * 10) / 10.0;
    }

    private static List<Gap> gaps(Measure measure, List<Sample> samples) {
        Sample best = samples.stream().max(Comparator.comparingDouble(Sample::mean)).orElse(null);
        if (best == null) {
            return List.of();
        }
        return samples.stream()
                .filter(sample -> measure == Measure.SCORE ? best.mean() - sample.mean() >= SCORE_GAP
                        : sample.mean() < MIN_RATIO * best.mean())
                .map(sample -> new Gap(measure, sample.group(), shown(measure, sample.mean()), best.group(),
                        shown(measure, best.mean()), certain(measure, sample, best) ? Level.ALERT : Level.WATCH))
                .toList();
    }

    private static boolean certain(Measure measure, Sample group, Sample best) {
        if (group.candidates() < MIN_FOR_ALERT || best.candidates() < MIN_FOR_ALERT) {
            return false;
        }
        double variance;
        if (measure == Measure.SCORE) {
            variance = group.error() + best.error();
        } else {
            int n = group.values().length;
            int m = best.values().length;
            double pooled = (group.mean() * n + best.mean() * m) / (n + m);
            variance = pooled * (1 - pooled) * (1.0 / n + 1.0 / m);
        }
        // Without any spread inside the groups, the difference between them is not chance.
        return best.mean() - group.mean() >= SIGNIFICANT * Math.sqrt(variance);
    }

    /** Most used engine first. */
    static List<Engine> engines(List<Row> rows) {
        record Key(String engine, String model) {
        }
        return rows.stream().map(Row::score).filter(Objects::nonNull)
                .collect(Collectors.groupingBy(score -> new Key(score.getEngine(), score.getModel()))).entrySet().stream()
                .map(e -> {
                    List<Instant> dates = e.getValue().stream().map(MatchScoreDto::getComputedAt).filter(Objects::nonNull).sorted().toList();
                    return new Engine(e.getKey().engine(), e.getKey().model(), e.getValue().size(), average(e.getValue()),
                            dates.isEmpty() ? null : dates.getFirst(), dates.isEmpty() ? null : dates.getLast());
                })
                .sorted(Comparator.comparingInt(Engine::scores).reversed()).toList();
    }

    static double average(List<MatchScoreDto> scores) {
        return round(scores.stream().mapToDouble(MatchScoreDto::getScore).average().orElse(0));
    }
}
