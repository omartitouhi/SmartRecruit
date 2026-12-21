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

/** A language asked by an offer with its minimum CEFR level (BE-JOB-19), row of {@code job_required_languages}. */
@Embeddable
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@EqualsAndHashCode
@ToString
public class JobLanguage {

    public static final int NAME_MAX = 50;

    @Column(length = NAME_MAX)
    private String language;

    @Enumerated(EnumType.STRING)
    @Column(length = 10)
    private LanguageLevel minLevel;
}
