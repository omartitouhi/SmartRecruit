package com.smartrecruit.job.dto;

import com.smartrecruit.job.model.Job;

import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.function.Function;

/** BE-DASH-05: what the offers of the last 90 days ask for; most frequent first. */
public record MarketStats(long offers, List<Count> skills, List<Count> contracts, List<Count> cities) {

    private static final int TOP = 20;

    public record Count(String name, long offers) {
    }

    public static MarketStats of(List<Job> jobs) {
        return new MarketStats(jobs.size(),
                top(jobs, job -> job.getRequiredSkills().stream().map(skill -> skill.getName()).toList()),
                top(jobs, job -> job.getContractType() == null ? List.of() : List.of(job.getContractType().name())),
                top(jobs, job -> job.getLocation() == null ? List.of() : List.of(city(job.getLocation()))));
    }

    /** « Tunis, Lac 2 » counts for Tunis. */
    private static String city(String location) {
        return location.split("[,(]", 2)[0].strip();
    }

    /** Each value once per offer, whatever its case; shown with the first spelling met. */
    private static List<Count> top(List<Job> jobs, Function<Job, List<String>> values) {
        Map<String, String> labels = new HashMap<>();
        Map<String, Long> totals = new HashMap<>();
        for (Job job : jobs) {
            Set<String> seen = new HashSet<>();
            for (String value : values.apply(job)) {
                String key = value.strip().toLowerCase(Locale.ROOT);
                if (!key.isEmpty() && seen.add(key)) {
                    labels.putIfAbsent(key, value.strip());
                    totals.merge(key, 1L, Long::sum);
                }
            }
        }
        return totals.entrySet().stream()
                .sorted(Map.Entry.<String, Long>comparingByValue().reversed().thenComparing(Map.Entry.comparingByKey()))
                .limit(TOP).map(entry -> new Count(labels.get(entry.getKey()), entry.getValue())).toList();
    }
}
