package com.smartrecruit.application.dto;

import com.smartrecruit.application.model.Application;
import com.smartrecruit.application.model.ApplicationStatus;
import com.smartrecruit.application.model.StatusHistoryEntry;

import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Objects;
import java.util.OptionalDouble;

/**
 * BE-DASH-03: how many applications reached each step, from their history. An application accepted or rejected later
 * still counts in the steps it went through; {@code averageTimeToHireDays} is null without any hire.
 */
public record FunnelStats(List<Step> steps, long rejected, Double averageTimeToHireDays) {

    private static final List<ApplicationStatus> STEPS = List.of(ApplicationStatus.RECEIVED, ApplicationStatus.IN_REVIEW,
            ApplicationStatus.INTERVIEW, ApplicationStatus.ACCEPTED);
    private static final double SECONDS_PER_DAY = 86_400d;

    /** {@code conversionRate}: share (0..1) of the previous step that reached this one, null for the first step or after an empty one. */
    public record Step(ApplicationStatus status, long reached, Double conversionRate) {
    }

    public static FunnelStats of(List<Application> applications) {
        long[] reached = new long[STEPS.size()];
        for (Application application : applications) {
            int furthest = application.getStatusHistory().stream().map(StatusHistoryEntry::getStatus)
                    .mapToInt(STEPS::indexOf).max().orElse(0);
            for (int step = 0; step <= Math.max(furthest, 0); step++) {
                reached[step]++;
            }
        }
        List<Step> steps = new ArrayList<>();
        for (int i = 0; i < reached.length; i++) {
            Double rate = i == 0 || reached[i - 1] == 0 ? null : Math.round(1000d * reached[i] / reached[i - 1]) / 1000d;
            steps.add(new Step(STEPS.get(i), reached[i], rate));
        }
        OptionalDouble days = applications.stream()
                .filter(application -> application.getAppliedAt() != null)
                .flatMap(application -> application.getStatusHistory().stream()
                        .filter(entry -> entry.getStatus() == ApplicationStatus.ACCEPTED)
                        .map(StatusHistoryEntry::getChangedAt).filter(Objects::nonNull).limit(1)
                        .map(at -> Duration.between(application.getAppliedAt(), at).toSeconds() / SECONDS_PER_DAY))
                .mapToDouble(Double::doubleValue).average();
        return new FunnelStats(steps,
                applications.stream().filter(application -> application.getStatus() == ApplicationStatus.REJECTED).count(),
                days.isPresent() ? Math.round(days.getAsDouble() * 10) / 10d : null);
    }
}
