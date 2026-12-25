package com.smartrecruit.job.service;

import com.smartrecruit.job.model.BadgeLevel;
import com.smartrecruit.job.model.SkillBadge;
import com.smartrecruit.job.repository.SkillBadgeRepository;
import org.junit.jupiter.api.Test;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/** BE-JOB-12: a passed test earns a badge; a badge older than 2 years is expired. */
class SkillBadgeServiceTest {

    private static final Instant NOW = Instant.parse("2026-12-10T10:00:00Z");

    private final SkillBadgeRepository repository = mock(SkillBadgeRepository.class);
    private final SkillBadgeService service = new SkillBadgeService(repository, Clock.fixed(NOW, ZoneOffset.UTC));
    private final UUID candidateId = UUID.randomUUID();

    @Test
    void passedTestEarnsBadge() {
        when(repository.findByCandidateIdAndSkillIgnoreCase(candidateId, "Java")).thenReturn(Optional.empty());
        when(repository.save(any())).thenAnswer(call -> call.getArgument(0));

        SkillBadge badge = service.onTestGraded(new TestGraded(candidateId, UUID.randomUUID(), " Java ", 80, 60)).orElseThrow();

        assertThat(badge.getSkill()).isEqualTo("Java");
        assertThat(badge.getLevel()).isEqualTo(BadgeLevel.ADVANCED);
        assertThat(badge.getAwardedAt()).isEqualTo(NOW);
    }

    @Test
    void failedTestEarnsNothing() {
        assertThat(service.onTestGraded(new TestGraded(candidateId, UUID.randomUUID(), "Java", 50, 60))).isEmpty();
        verify(repository, never()).save(any());
    }

    @Test
    void badgeOlderThanTwoYearsIsExpired() {
        SkillBadge old = SkillBadge.builder().id(UUID.randomUUID()).candidateId(candidateId).skill("SQL")
                .level(BadgeLevel.EXPERT).score(95).awardedAt(Instant.parse("2024-12-09T10:00:00Z")).build();
        SkillBadge recent = SkillBadge.builder().id(UUID.randomUUID()).candidateId(candidateId).skill("Java")
                .level(BadgeLevel.INTERMEDIATE).score(60).awardedAt(Instant.parse("2025-01-01T10:00:00Z")).build();
        when(repository.findByCandidateIdOrderByAwardedAtDesc(candidateId)).thenReturn(List.of(recent, old));

        assertThat(service.list(candidateId)).extracting("skill", "expired")
                .containsExactly(org.assertj.core.groups.Tuple.tuple("Java", false),
                        org.assertj.core.groups.Tuple.tuple("SQL", true));
    }
}
