package com.smartrecruit.application.aiinterview;

import com.smartrecruit.application.aiinterview.AiInterviewSetup.Question;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Id;
import jakarta.persistence.Index;
import jakarta.persistence.Table;
import jakarta.persistence.Version;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/** First interview of one application (BE-AIINT-02): at most one, answered with the AI or, when the candidate refuses it, in a plain form. */
@Entity
@Table(name = "ai_interviews", indexes = {@Index(name = "ix_ai_interviews_job", columnList = "jobId"),
        @Index(name = "ix_ai_interviews_candidate", columnList = "candidateId"),
        @Index(name = "ix_ai_interviews_delete_after", columnList = "deleteAfter")})
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class AiInterview {

    public enum Status {
        INVITED, IN_PROGRESS, COMPLETED,
        /** Kept only to say that it took place: answers, recordings, notes and review are gone. */
        ERASED
    }

    public enum Mode {
        /** The AI asks follow-up questions and prepares notes. */
        AI,
        /** Same questions in a form, read by a person only: no follow-up, no recording, no note of the AI. */
        WITHOUT_AI
    }

    /**
     * @param question    rank of the question of the company it belongs to
     * @param text        what the candidate read
     * @param answer      empty when passed
     * @param recordingId null for a written answer
     */
    public record Exchange(int question, String text, boolean followUp, String answer, UUID recordingId, Instant answeredAt) {
    }

    /** What the answers contain on a criterion. Never a score, and nothing about the person. */
    public enum Level {
        SOLID, PARTIAL, WEAK,
        /** Off the question, or not in French: the rules cannot tell, a person has to read. */
        TO_CHECK,
        NONE
    }

    /** What a passage shows, or what is missing from the answer. */
    public enum Aspect {
        SITUATION, ROLE, ACTION, RESULT, EXPLANATION, LINK_TO_JOB, DETAIL
    }

    /** @param quote copied word for word from the answers */
    public record Evidence(String quote, Aspect shows) {
    }

    public record Note(String criterion, Level level, List<Evidence> evidence, List<Aspect> missing) {
    }

    /** @param engine {@code rules}, or the name of the model that picked the passages */
    public record Notes(List<Note> criteria, String engine, Instant preparedAt) {
    }

    /** What a person of the company concluded; never shown to the candidate, like the evaluations of the interviews. */
    public record Review(Map<String, Integer> ratings, String comment, UUID reviewedBy, Instant reviewedAt) {
    }

    @Id
    private UUID applicationId;

    /** Two answers sent at the same time: the second one is refused. */
    @Version
    @Column(nullable = false)
    private Long lockVersion;

    @Column(nullable = false)
    private UUID jobId;

    @Column(nullable = false)
    private UUID companyId;

    @Column(nullable = false)
    private UUID candidateId;

    @Column(length = 200)
    private String jobTitle;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 20)
    private Status status;

    /** Null until the candidate chose. */
    @Enumerated(EnumType.STRING)
    @Column(length = 20)
    private Mode mode;

    @JdbcTypeCode(SqlTypes.JSON)
    @Column(nullable = false)
    private List<Question> questions;

    private int followUps;

    private int daysToAnswer;

    private int retentionDays;

    @Column(nullable = false)
    private Instant invitedAt;

    /** Null when the offer invites by itself. */
    private UUID invitedBy;

    @Column(nullable = false)
    private Instant expiresAt;

    /** When the candidate agreed to the AI; null without AI. */
    private Instant consentAt;

    /** The candidate also agreed to the recording of their voice. */
    private boolean voiceConsent;

    /** The candidate took back their agreement: only the form is left. */
    private boolean withoutAiOnly;

    @JdbcTypeCode(SqlTypes.JSON)
    @Column(nullable = false)
    private List<Exchange> exchanges;

    @Column(length = 600)
    private String pendingFollowUp;

    private Instant completedAt;

    @Column(nullable = false)
    private Instant deleteAfter;

    /** Null without AI, and while they are being prepared. */
    @JdbcTypeCode(SqlTypes.JSON)
    private Notes notes;

    @JdbcTypeCode(SqlTypes.JSON)
    private Review review;

    /** Rank of the question being asked; the number of questions once they are all answered. */
    public int currentQuestion() {
        int asked = (int) exchanges.stream().filter(exchange -> !exchange.followUp()).count();
        return pendingFollowUp == null ? asked : asked - 1;
    }

    /** Null when there is nothing left to ask. */
    public String currentText() {
        if (pendingFollowUp != null) {
            return pendingFollowUp;
        }
        int at = currentQuestion();
        return at < questions.size() ? questions.get(at).text() : null;
    }

    public boolean expired(Instant now) {
        return (status == Status.INVITED || status == Status.IN_PROGRESS) && !now.isBefore(expiresAt);
    }
}
