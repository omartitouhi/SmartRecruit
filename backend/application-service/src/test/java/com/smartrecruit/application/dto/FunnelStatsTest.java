package com.smartrecruit.application.dto;

import com.smartrecruit.application.model.Application;
import com.smartrecruit.application.model.ApplicationStatus;
import com.smartrecruit.application.model.StatusHistoryEntry;
import org.junit.jupiter.api.Test;

import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

import static com.smartrecruit.application.model.ApplicationStatus.ACCEPTED;
import static com.smartrecruit.application.model.ApplicationStatus.INTERVIEW;
import static com.smartrecruit.application.model.ApplicationStatus.IN_REVIEW;
import static com.smartrecruit.application.model.ApplicationStatus.RECEIVED;
import static com.smartrecruit.application.model.ApplicationStatus.REJECTED;
import static org.assertj.core.api.Assertions.assertThat;

/** BE-DASH-03. */
class FunnelStatsTest {

    private static final Instant APPLIED = Instant.parse("2026-03-01T08:00:00Z");

    /** One day between two steps. */
    private static Application through(ApplicationStatus... steps) {
        Application application = Application.builder().id(UUID.randomUUID()).appliedAt(APPLIED).status(steps[steps.length - 1]).build();
        for (int i = 0; i < steps.length; i++) {
            application.getStatusHistory().add(new StatusHistoryEntry(steps[i], APPLIED.plus(Duration.ofDays(i)), UUID.randomUUID()));
        }
        return application;
    }

    @Test
    void aRejectedApplicationStillCountsInTheStepsItReached() {
        FunnelStats stats = FunnelStats.of(List.of(through(RECEIVED), through(RECEIVED, IN_REVIEW),
                through(RECEIVED, IN_REVIEW, INTERVIEW, REJECTED), through(RECEIVED, IN_REVIEW, INTERVIEW, ACCEPTED)));

        assertThat(stats.steps()).containsExactly(new FunnelStats.Step(RECEIVED, 4, null), new FunnelStats.Step(IN_REVIEW, 3, 0.75),
                new FunnelStats.Step(INTERVIEW, 2, 0.667), new FunnelStats.Step(ACCEPTED, 1, 0.5));
        assertThat(stats.rejected()).isEqualTo(1);
        assertThat(stats.averageTimeToHireDays()).isEqualTo(3.0);
    }

    @Test
    void withoutApplicationsThereIsNoRateNorDelay() {
        FunnelStats stats = FunnelStats.of(List.of());

        assertThat(stats.steps()).hasSize(4).allSatisfy(step -> {
            assertThat(step.reached()).isZero();
            assertThat(step.conversionRate()).isNull();
        });
        assertThat(stats.averageTimeToHireDays()).isNull();
    }

    @Test
    void incompleteOldRowsCountAsReceivedAndGiveNoDelay() {
        Application noHistory = Application.builder().id(UUID.randomUUID()).status(RECEIVED).build();
        Application noDate = through(RECEIVED, IN_REVIEW, INTERVIEW, ACCEPTED);
        noDate.setAppliedAt(null);

        FunnelStats stats = FunnelStats.of(List.of(noHistory, noDate));

        assertThat(stats.steps().getFirst().reached()).isEqualTo(2);
        assertThat(stats.averageTimeToHireDays()).isNull();
    }
}
