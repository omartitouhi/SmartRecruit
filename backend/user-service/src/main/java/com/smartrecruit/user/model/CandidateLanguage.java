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
 * A language spoken by a candidate with its CEFR level (BE-USER-11).
 * <p>
 * Stored in the {@code candidate_languages} table that held the plain names before: the name keeps
 * its {@code languages} column and the level column is nullable, so older rows read with an empty level.
 */
@Embeddable
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@EqualsAndHashCode
@ToString
public class CandidateLanguage {

    @Column(name = "languages")
    private String language;

    @Enumerated(EnumType.STRING)
    @Column(name = "level", length = 10)
    private LanguageLevel level;

    public static CandidateLanguage of(String language) {
        return new CandidateLanguage(language, null);
    }
}
