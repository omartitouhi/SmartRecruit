package com.smartrecruit.job.service;

import com.smartrecruit.job.dto.SkillBadgeResponse;
import com.smartrecruit.job.model.BadgeLevel;
import com.smartrecruit.job.model.SkillBadge;
import com.smartrecruit.job.repository.SkillBadgeRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

/** Skill badges earned by passing technical tests (BE-JOB-12); a badge expires after 2 years. */
@Service
@RequiredArgsConstructor
public class SkillBadgeService {

    static final int VALIDITY_YEARS = 2;

    private final SkillBadgeRepository badges;
    private final Clock clock;

    /**
     * Runs in the grading transaction: awards (or refreshes) the badge of the tested skill when the
     * test is passed.
     *
     * @return the badge, empty when the test is failed or has no skill
     */
    @EventListener
    @Transactional
    public Optional<SkillBadge> onTestGraded(TestGraded event) {
        if (event.skill() == null || event.skill().isBlank() || event.score() < event.minScore()) {
            return Optional.empty();
        }
        String skill = event.skill().strip();
        SkillBadge badge = badges.findByCandidateIdAndSkillIgnoreCase(event.candidateId(), skill)
                .orElseGet(() -> SkillBadge.builder().id(UUID.randomUUID()).candidateId(event.candidateId())
                        .skill(skill).build());
        badge.setLevel(BadgeLevel.of(event.score()));
        badge.setScore(event.score());
        badge.setAwardedAt(Instant.now(clock));
        return Optional.of(badges.save(badge));
    }

    @Transactional(readOnly = true)
    public List<SkillBadgeResponse> list(UUID candidateId) {
        Instant now = Instant.now(clock);
        return badges.findByCandidateIdOrderByAwardedAtDesc(candidateId).stream()
                .map(badge -> SkillBadgeResponse.from(badge, isExpired(badge, now)))
                .toList();
    }

    /** Right to be forgotten (BE-SEC-02): idempotent. */
    @Transactional
    public void eraseCandidate(UUID candidateId) {
        badges.deleteByCandidateId(candidateId);
    }

    static boolean isExpired(SkillBadge badge, Instant now) {
        return badge.getAwardedAt().atZone(ZoneOffset.UTC).plusYears(VALIDITY_YEARS).toInstant().isBefore(now);
    }
}
