package com.smartrecruit.application.aiinterview;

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

import java.time.Instant;
import java.util.List;
import java.util.UUID;

/** What a company asks in the first interview of an offer (BE-AIINT-01). An invitation copies it: a later change only counts for the next ones. */
@Entity
@Table(name = "ai_interview_setups")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class AiInterviewSetup {

    /** One question for each criterion: the same ones, in the same order, for every candidate. */
    public record Question(String criterion, String text) {
    }

    private static final List<Question> DEFAULT_QUESTIONS = List.of(
            new Question("Motivation", "Qu'est-ce qui vous attire dans ce poste, et pourquoi maintenant ?"),
            new Question("Expérience", "Racontez une mission ou un projet proche de ce poste : qu'avez-vous fait vous-même, et avec quel résultat ?"),
            new Question("Résolution de problèmes", "Décrivez un problème difficile que vous avez rencontré : comment l'avez-vous résolu ?"),
            new Question("Travail en équipe", "Racontez un désaccord dans une équipe : comment avez-vous avancé ensemble ?"));

    @Id
    private UUID jobId;

    @Column(nullable = false)
    private UUID companyId;

    /** Off: no new invitation. The interviews already sent go on. */
    private boolean enabled;

    /** Invites each new application by itself; otherwise a recruiter chooses who. */
    private boolean autoInvite;

    @JdbcTypeCode(SqlTypes.JSON)
    @Column(nullable = false)
    private List<Question> questions;

    /** Follow-up questions at most on each answer. */
    private int followUps;

    private int daysToAnswer;

    /** After this many days the answers, the recordings and the notes are erased. */
    private int retentionDays;

    private UUID updatedBy;

    /** Null until the company saves it. */
    private Instant updatedAt;

    static AiInterviewSetup proposed(UUID jobId, UUID companyId) {
        return builder().jobId(jobId).companyId(companyId).questions(DEFAULT_QUESTIONS).followUps(1).daysToAnswer(7).retentionDays(180).build();
    }
}
