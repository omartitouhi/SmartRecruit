package com.smartrecruit.job.model;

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

/** One step of the recruitment process announced on an offer (BE-JOB-21), row of {@code job_recruitment_steps}. */
@Embeddable
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@EqualsAndHashCode
@ToString
public class RecruitmentStep {

    public static final int NAME_MAX = 80;
    public static final int DURATION_MAX = 60;

    @Column(length = NAME_MAX)
    private String name;

    /** Free text such as "1 semaine", optional. */
    @Column(length = DURATION_MAX)
    private String duration;

    @Enumerated(EnumType.STRING)
    @Column(length = 20)
    private RecruitmentStage stage;
}
