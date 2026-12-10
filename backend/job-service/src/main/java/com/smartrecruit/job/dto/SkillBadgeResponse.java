package com.smartrecruit.job.dto;

import com.smartrecruit.job.model.BadgeLevel;
import com.smartrecruit.job.model.SkillBadge;

import java.time.Instant;
import java.util.UUID;

/** A verified skill badge (BE-JOB-12); {@code expired} once it is more than 2 years old. */
public record SkillBadgeResponse(UUID id, String skill, BadgeLevel level, int score, Instant awardedAt,
                                 boolean expired) {

    public static SkillBadgeResponse from(SkillBadge badge, boolean expired) {
        return new SkillBadgeResponse(badge.getId(), badge.getSkill(), badge.getLevel(), badge.getScore(),
                badge.getAwardedAt(), expired);
    }
}
