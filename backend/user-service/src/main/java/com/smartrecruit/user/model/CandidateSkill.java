package com.smartrecruit.user.model;

import jakarta.persistence.Column;
import jakarta.persistence.Embeddable;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import lombok.AllArgsConstructor;
import lombok.EqualsAndHashCode;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;
import lombok.ToString;

/**
 * A skill of a candidate with its self-assessed level and years of practice (BE-USER-10).
 * <p>
 * Stored in the {@code candidate_skills} table that held the plain names before: the name keeps its
 * {@code skills} column and the new columns are nullable, so older rows read with an empty level
 * ("à confirmer") and no years.
 */
@Embeddable
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@EqualsAndHashCode
@ToString
public class CandidateSkill {

    @Column(name = "skills")
    private String name;

    /** Null until the candidate confirms it (older rows, CV suggestions). */
    @Enumerated(EnumType.STRING)
    @Column(name = "level", length = 20)
    private SkillLevel level;

    /** Years of practice, 0 to 50; null when unknown. */
    @Column(name = "years")
    private Integer years;

    public static CandidateSkill of(String name) {
        return new CandidateSkill(name, null, null);
    }
}
