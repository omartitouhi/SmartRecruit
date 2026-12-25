package com.smartrecruit.application.fairness;

import com.smartrecruit.application.client.CandidateGroupsClient.CandidateGroup;
import com.smartrecruit.application.dto.MatchScoreDto;
import com.smartrecruit.application.fairness.FairnessReport.Dimension;
import com.smartrecruit.application.fairness.FairnessReport.Engine;
import com.smartrecruit.application.fairness.FairnessReport.Gap;
import com.smartrecruit.application.fairness.FairnessReport.Group;
import com.smartrecruit.application.fairness.FairnessReport.Level;
import com.smartrecruit.application.fairness.FairnessReport.Measure;
import com.smartrecruit.application.fairness.FairnessStatistics.Row;
import com.smartrecruit.application.model.ApplicationStatus;
import org.junit.jupiter.api.Test;

import java.time.Instant;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/** BE-FAIR-02 — groups, gaps and engines. */
class FairnessStatisticsTest {

    private final List<Row> rows = new ArrayList<>();
    private final Map<UUID, CandidateGroup> groups = new HashMap<>();

    private static MatchScoreDto score(double value) {
        return new MatchScoreDto(value, List.of());
    }

    /** {@code count} candidates of a city, the first {@code accepted} accepted and the others rejected. */
    private void city(String city, int count, int accepted, double score) {
        for (int i = 0; i < count; i++) {
            UUID candidate = UUID.randomUUID();
            groups.put(candidate, new CandidateGroup(null, city, null));
            // One point around the average, so that the scores have a spread.
            rows.add(new Row(candidate, i < accepted ? ApplicationStatus.ACCEPTED : ApplicationStatus.REJECTED, i < accepted,
                    score(score + (i % 2 == 0 ? 1 : -1))));
        }
    }

    private Dimension locations() {
        Dimension dimension = FairnessStatistics.dimensions(rows, groups).get(1);
        assertThat(dimension.key()).isEqualTo("LOCATION");
        assertThat(dimension.usedByScore()).isFalse();
        return dimension;
    }

    @Test
    void aLargeAndCertainGapIsAnAlert() {
        city("Tunis", 40, 20, 80);
        city("Sfax", 40, 6, 60);

        Dimension dimension = locations();
        assertThat(dimension.groups()).containsExactly(new Group("Sfax", 40, 40, 60.0, 15.0, 15.0),
                new Group("Tunis", 40, 40, 80.0, 50.0, 50.0));
        assertThat(dimension.gaps()).containsExactlyInAnyOrder(
                new Gap(Measure.SCORE, "Sfax", 60.0, "Tunis", 80.0, Level.ALERT),
                new Gap(Measure.INTERVIEW, "Sfax", 15.0, "Tunis", 50.0, Level.ALERT),
                new Gap(Measure.ACCEPTANCE, "Sfax", 15.0, "Tunis", 50.0, Level.ALERT));
    }

    @Test
    void aLargeGapThatChanceExplainsIsOnlyWatched() {
        city("Tunis", 30, 15, 70);
        city("Sfax", 30, 11, 70);
        assertThat(locations().gaps()).extracting(Gap::level).containsExactly(Level.WATCH, Level.WATCH);
    }

    @Test
    void tooFewCandidatesNeverGiveAnAlert() {
        city("Tunis", 40, 40, 90);
        city("Sfax", 19, 0, 20);
        assertThat(locations().gaps()).hasSize(3).extracting(Gap::level).containsOnly(Level.WATCH);
    }

    @Test
    void fourFifthsAndUnderTenPointsAreNoGap() {
        city("Tunis", 100, 50, 80);
        city("Sfax", 100, 40, 70.1);
        assertThat(locations().gaps()).isEmpty();
    }

    @Test
    void smallAndUnknownGroupsAreOnlyCounted() {
        city("Tunis", 5, 1, 70);
        city("Gabès", 4, 0, 10);
        city(null, 3, 0, 10);
        rows.add(new Row(UUID.randomUUID(), ApplicationStatus.RECEIVED, false, null)); // deleted account

        Dimension dimension = locations();
        assertThat(dimension.groups()).extracting(Group::key).containsExactly("Tunis");
        assertThat(dimension.hiddenApplications()).isEqualTo(4);
        assertThat(dimension.unknownApplications()).isEqualTo(4);
        assertThat(dimension.gaps()).isEmpty();
    }

    @Test
    void severalApplicationsOfFewCandidatesStayHidden() {
        UUID candidate = UUID.randomUUID();
        groups.put(candidate, new CandidateGroup(null, "Tunis", null));
        for (int i = 0; i < 10; i++) {
            rows.add(new Row(candidate, ApplicationStatus.RECEIVED, false, score(50)));
        }
        assertThat(locations().groups()).isEmpty();
    }

    @Test
    void spellingsOfACityAreOneGroup() {
        city("Béja", 3, 0, 50);
        city("beja", 2, 0, 50);
        city("Ben Arous", 4, 0, 50);
        city("ben-arous", 2, 0, 50);
        assertThat(locations().groups()).extracting(Group::key).containsExactly("Ben Arous", "Béja");
    }

    @Test
    void aMeasureNeedsEnoughCandidates() {
        for (int i = 0; i < 6; i++) {
            UUID candidate = UUID.randomUUID();
            groups.put(candidate, new CandidateGroup("BAC_5", null, "OVER_8"));
            rows.add(new Row(candidate, i < 4 ? ApplicationStatus.ACCEPTED : ApplicationStatus.RECEIVED, i < 4, i < 5 ? score(50) : null));
        }
        Dimension education = FairnessStatistics.dimensions(rows, groups).getFirst();
        assertThat(education.usedByScore()).isTrue();
        assertThat(education.groups()).containsExactly(new Group("BAC_5", 6, 6, 50.0, 66.7, null));
    }

    @Test
    void enginesAreCountedWithTheirDates() {
        Instant first = Instant.parse("2026-12-01T10:00:00Z");
        Instant last = Instant.parse("2026-12-20T10:00:00Z");
        for (Instant at : List.of(last, first)) {
            MatchScoreDto score = score(at == first ? 50 : 61);
            score.setEngine("llm");
            score.setModel("qwen");
            score.setComputedAt(at);
            rows.add(new Row(UUID.randomUUID(), ApplicationStatus.RECEIVED, false, score));
        }
        rows.add(new Row(UUID.randomUUID(), ApplicationStatus.RECEIVED, false, score(40)));
        rows.add(new Row(UUID.randomUUID(), ApplicationStatus.RECEIVED, false, null));
        assertThat(FairnessStatistics.engines(rows)).containsExactly(new Engine("llm", "qwen", 2, 55.5, first, last),
                new Engine(null, null, 1, 40.0, null, null));
    }
}
