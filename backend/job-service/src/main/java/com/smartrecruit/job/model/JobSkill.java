package com.smartrecruit.job.model;

import jakarta.persistence.Column;
import jakarta.persistence.Embeddable;
import lombok.AllArgsConstructor;
import lombok.EqualsAndHashCode;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;
import lombok.ToString;

/**
 * A skill asked by an offer (BE-JOB-18): mandatory or only desired, its weight (1 to 5) and an
 * optional minimum level (1 notions, 2 débutant, 3 intermédiaire, 4 avancé, 5 expert).
 * <p>
 * Stored in the {@code job_required_skills} table that held the plain skill names before: the name
 * keeps its {@code required_skills} column and the new columns are nullable, so rows written before
 * BE-JOB-18 read as mandatory with the default weight ({@link #normalized()}).
 */
@Embeddable
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@EqualsAndHashCode
@ToString
public class JobSkill {

    public static final int DEFAULT_WEIGHT = 3;
    public static final int MIN_SCALE = 1;
    public static final int MAX_SCALE = 5;

    @Column(name = "required_skills")
    private String name;

    /** Null on rows written before BE-JOB-18: read as mandatory. */
    private Boolean mandatory;

    /** 1 to 5; null on rows written before BE-JOB-18: read as {@link #DEFAULT_WEIGHT}. */
    private Integer weight;

    /** Optional minimum level, 1 to 5. */
    private Integer minLevel;

    /** A skill given by its name only (old payloads and old rows): mandatory, default weight. */
    public static JobSkill of(String name) {
        return new JobSkill(name, true, DEFAULT_WEIGHT, null);
    }

    public boolean isMandatory() {
        return mandatory == null || mandatory;
    }

    public int effectiveWeight() {
        return weight == null ? DEFAULT_WEIGHT : weight;
    }

    /** Copy with the defaults of old rows applied, so two lists compare on what the API shows. */
    public JobSkill normalized() {
        return new JobSkill(name, isMandatory(), effectiveWeight(), minLevel);
    }
}
