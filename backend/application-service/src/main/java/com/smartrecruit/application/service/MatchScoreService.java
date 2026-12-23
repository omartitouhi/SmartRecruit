package com.smartrecruit.application.service;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.smartrecruit.application.client.AiMatchingClient;
import com.smartrecruit.application.client.CandidateReadinessClient.CandidateLanguage;
import com.smartrecruit.application.client.CandidateReadinessClient.CandidateSkill;
import com.smartrecruit.application.dto.MatchScoreDto;
import com.smartrecruit.application.model.MatchScoreCacheEntry;
import com.smartrecruit.application.repository.MatchScoreCacheRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.stereotype.Service;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Clock;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.HexFormat;
import java.util.List;
import java.util.Locale;
import java.util.Objects;
import java.util.Optional;
import java.util.UUID;
import java.util.stream.Collectors;
import java.util.stream.Stream;

/** BE-MATCH-01/02: the score of a candidate for a job, from the cache when its inputs are unchanged. */
@Service
@RequiredArgsConstructor
@Slf4j
public class MatchScoreService {

    private final MatchScoreCacheRepository cache;
    private final AiMatchingClient ai;
    private final Clock clock;

    /**
     * @param cvParsedAt   when the candidate's CV was last analysed (user-service)
     * @param jobUpdatedAt when the job was last modified (job-service)
     * @throws com.smartrecruit.application.exception.ApiException 503 if the cache misses and ai-service fails
     */
    public MatchScoreDto scoreFor(UUID candidateId, UUID jobId, Instant cvParsedAt, Instant jobUpdatedAt) {
        return scoreFor(candidateId, jobId, cvParsedAt, jobUpdatedAt, List.of(), List.of());
    }

    /**
     * @param skills    the candidate's profile skills (AI-MATCH-05): only those with a level are sent to the AI
     *                  and take part in the cache key
     * @param languages the candidate's profile languages (AI-MATCH-06), with or without a level: all are sent
     *                  to the AI and take part in the cache key
     */
    public MatchScoreDto scoreFor(UUID candidateId, UUID jobId, Instant cvParsedAt, Instant jobUpdatedAt,
                                  List<CandidateSkill> skills, List<CandidateLanguage> languages) {
        Inputs inputs = Inputs.of(candidateId, jobId, cvParsedAt, jobUpdatedAt, skills, languages);
        return cached(inputs).orElseGet(() -> remember(inputs,
                ai.score(candidateId, jobId, inputs.candidateSkills(), inputs.candidateLanguages())));
    }

    /**
     * What a score depends on; also the request sent to ai-service through RabbitMQ (BE-OPS-13), hence the names of
     * {@code POST /api/v1/ai/matching/score}.
     */
    @JsonInclude(JsonInclude.Include.NON_EMPTY)
    public record Inputs(UUID cvId, UUID jobId, Instant cvParsedAt, Instant jobUpdatedAt,
                         List<CandidateSkill> candidateSkills, List<CandidateLanguage> candidateLanguages) {

        public Inputs {
            candidateSkills = candidateSkills == null ? List.of() : candidateSkills;
            candidateLanguages = candidateLanguages == null ? List.of() : candidateLanguages;
        }

        /** Only the skills with a level and the languages with a name count. */
        static Inputs of(UUID candidateId, UUID jobId, Instant cvParsedAt, Instant jobUpdatedAt,
                         List<CandidateSkill> skills, List<CandidateLanguage> languages) {
            return new Inputs(candidateId, jobId, cvParsedAt, jobUpdatedAt,
                    skills.stream().filter(skill -> skill.level() != null).toList(),
                    languages.stream().filter(language -> language.language() != null && !language.language().isBlank()).toList());
        }
    }

    Optional<MatchScoreDto> cached(Inputs inputs) {
        return cache.findByCandidateIdAndJobId(inputs.cvId(), inputs.jobId())
                .filter(entry -> sameInstant(entry.getCvParsedAt(), inputs.cvParsedAt())
                        && sameInstant(entry.getJobUpdatedAt(), inputs.jobUpdatedAt())
                        && Objects.equals(entry.getSkillsFingerprint(), skillsFingerprint(inputs.candidateSkills()))
                        && sameLanguages(entry.getLanguagesFingerprint(), languagesFingerprint(inputs.candidateLanguages())))
                .map(MatchScoreCacheEntry::getMatchScore);
    }

    MatchScoreDto remember(Inputs inputs, MatchScoreDto score) {
        MatchScoreCacheEntry entry = cache.findByCandidateIdAndJobId(inputs.cvId(), inputs.jobId())
                .orElseGet(MatchScoreCacheEntry::new);
        entry.setCandidateId(inputs.cvId());
        entry.setJobId(inputs.jobId());
        entry.setCvParsedAt(truncate(inputs.cvParsedAt()));
        entry.setJobUpdatedAt(truncate(inputs.jobUpdatedAt()));
        entry.setSkillsFingerprint(skillsFingerprint(inputs.candidateSkills()));
        entry.setLanguagesFingerprint(languagesFingerprint(inputs.candidateLanguages()));
        entry.setMatchScore(score);
        entry.setComputedAt(clock.instant());
        try {
            cache.save(entry);
        } catch (DataIntegrityViolationException e) {
            log.debug("Concurrent match score computation for the same pair, keeping the other entry");
        }
        return score;
    }

    /**
     * Order-independent summary of the leveled skills; null without any, so entries computed before
     * AI-MATCH-05 stay valid for candidates who have not set a level (their score is unchanged).
     */
    private static String skillsFingerprint(List<CandidateSkill> leveled) {
        if (leveled.isEmpty()) {
            return null;
        }
        return sha256(leveled.stream().map(skill -> normalized(skill.name()) + ":" + skill.level()));
    }

    /** Order-independent summary of the languages; never null, so that adding a first language is noticed. */
    private static String languagesFingerprint(List<CandidateLanguage> languages) {
        return sha256(languages.stream().map(language -> normalized(language.language()) + ":"
                + Objects.requireNonNullElse(language.level(), "")));
    }

    /** A null stored value is a row from before AI-MATCH-06, whose job had no required language: still valid. */
    private static boolean sameLanguages(String stored, String current) {
        return stored == null || stored.equals(current);
    }

    private static String normalized(String name) {
        return name.trim().toLowerCase(Locale.ROOT);
    }

    private static String sha256(Stream<String> items) {
        String joined = items.sorted().collect(Collectors.joining("|"));
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256")
                    .digest(joined.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("SHA-256 indisponible", e);
        }
    }

    /** Databases keep microseconds (and may round), JSON carries nanoseconds: store and compare truncated. */
    private static boolean sameInstant(Instant stored, Instant current) {
        return Objects.equals(truncate(stored), truncate(current));
    }

    private static Instant truncate(Instant instant) {
        return instant == null ? null : instant.truncatedTo(ChronoUnit.MICROS);
    }
}
