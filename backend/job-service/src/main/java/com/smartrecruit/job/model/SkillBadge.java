package com.smartrecruit.job.model;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Id;
import jakarta.persistence.Index;
import jakarta.persistence.Table;
import jakarta.persistence.UniqueConstraint;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.time.Instant;
import java.util.UUID;

/**
 * Verified skill of a candidate, earned by passing a technical test (BE-JOB-12). One badge per
 * candidate and skill: passing again refreshes its level and date.
 */
@Entity
@Table(name = "skill_badges",
        uniqueConstraints = @UniqueConstraint(name = "uk_skill_badge_candidate_skill", columnNames = {"candidateId", "skill"}),
        indexes = @Index(name = "idx_skill_badge_candidate", columnList = "candidateId"))
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class SkillBadge {

    @Id
    private UUID id;

    private UUID candidateId;

    @Column(length = 100)
    private String skill;

    @Enumerated(EnumType.STRING)
    @Column(length = 20)
    private BadgeLevel level;

    /** Score of the test that earned the badge, in percent. */
    private int score;

    private Instant awardedAt;
}
