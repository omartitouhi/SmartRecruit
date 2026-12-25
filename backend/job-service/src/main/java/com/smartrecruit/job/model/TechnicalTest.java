package com.smartrecruit.job.model;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

import java.util.List;
import java.util.UUID;

/** Timed test of an offer: multiple-choice questions (BE-JOB-11) and coding exercises (BE-CODE-02), at most one per offer: the id is the one of the offer. */
@Entity
@Table(name = "technical_tests")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class TechnicalTest {

    /** {@code correct}: index of the right option, never sent to a candidate. */
    public record Question(UUID id, String text, List<String> options, int correct) {
    }

    @Id
    private UUID jobId;

    private int durationMinutes;

    /** Minimum score to pass, in percent. */
    private int passScore;

    /** Skill proven by the test: passing it earns a badge (BE-JOB-12). Optional. */
    @Column(length = 100)
    private String skill;

    @JdbcTypeCode(SqlTypes.JSON)
    private List<Question> questions;

    /** Null in tests older than BE-CODE-02. */
    @JdbcTypeCode(SqlTypes.JSON)
    private List<CodingExercise> exercises;

    public List<CodingExercise> getExercises() {
        return exercises == null ? List.of() : exercises;
    }
}
