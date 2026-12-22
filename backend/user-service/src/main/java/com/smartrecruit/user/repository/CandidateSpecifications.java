package com.smartrecruit.user.repository;

import com.smartrecruit.user.model.CandidateProfile;
import com.smartrecruit.user.model.CandidateSkill;
import com.smartrecruit.user.model.SkillLevel;
import jakarta.persistence.criteria.Join;
import jakarta.persistence.criteria.Predicate;
import jakarta.persistence.criteria.Root;
import jakarta.persistence.criteria.Subquery;
import org.springframework.data.jpa.domain.Specification;

import java.util.Arrays;
import java.util.Locale;
import java.util.UUID;

/** Filters of the talent search (BE-USER-06), same text rules as the offer search of job-service. */
public final class CandidateSpecifications {

    private static final char ESCAPE = '\\';

    private CandidateSpecifications() {
    }

    /** The candidate opted in; null (never answered) is a no. */
    public static Specification<CandidateProfile> isSearchable() {
        return (root, query, cb) -> cb.isTrue(root.get("searchable"));
    }

    /** A hidden city never matches: the filter would otherwise reveal it. */
    public static Specification<CandidateProfile> locatedIn(String location) {
        String escaped = location.strip().toLowerCase(Locale.ROOT)
                .replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_");
        return (root, query, cb) -> cb.and(
                cb.or(cb.isNull(root.get("locationVisible")), cb.isTrue(root.get("locationVisible"))),
                cb.like(cb.lower(root.get("location")), "%" + escaped + "%", ESCAPE));
    }

    /**
     * The candidate has the skill (case-insensitive), at {@code minLevel} or above when given.
     *
     * @param name     null for any skill
     * @param minLevel null for any level, including the unconfirmed ones
     */
    public static Specification<CandidateProfile> hasSkill(String name, SkillLevel minLevel) {
        return (root, query, cb) -> {
            Subquery<UUID> matching = query.subquery(UUID.class);
            Root<CandidateProfile> candidate = matching.from(CandidateProfile.class);
            Join<CandidateProfile, CandidateSkill> skill = candidate.join("skills");
            Predicate condition = cb.conjunction();
            if (name != null) {
                condition = cb.and(condition, cb.equal(cb.lower(skill.get("name")), name.strip().toLowerCase(Locale.ROOT)));
            }
            if (minLevel != null) {
                condition = cb.and(condition, skill.get("level").in(
                        Arrays.stream(SkillLevel.values()).filter(level -> level.compareTo(minLevel) >= 0).toList()));
            }
            matching.select(candidate.get("id")).where(condition);
            return root.get("id").in(matching);
        };
    }
}
