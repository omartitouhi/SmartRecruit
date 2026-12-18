package com.smartrecruit.application.service;

import com.smartrecruit.application.client.AiMatchingClient;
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
import java.util.Comparator;
import java.util.HexFormat;
import java.util.List;
import java.util.Locale;
import java.util.Objects;
import java.util.UUID;
import java.util.stream.Collectors;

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
        return scoreFor(candidateId, jobId, cvParsedAt, jobUpdatedAt, List.of());
    }

    /**
     * @param skills the candidate's profile skills (AI-MATCH-05): only those with a level are sent to the AI
     *               and take part in the cache key
     */
    public MatchScoreDto scoreFor(UUID candidateId, UUID jobId, Instant cvParsedAt, Instant jobUpdatedAt,
                                  List<CandidateSkill> skills) {
        List<CandidateSkill> leveled = skills.stream().filter(skill -> skill.level() != null).toList();
        String fingerprint = fingerprint(leveled);
        var cached = cache.findByCandidateIdAndJobId(candidateId, jobId);
        if (cached.isPresent() && sameInstant(cached.get().getCvParsedAt(), cvParsedAt)
                && sameInstant(cached.get().getJobUpdatedAt(), jobUpdatedAt)
                && Objects.equals(cached.get().getSkillsFingerprint(), fingerprint)) {
            return cached.get().getMatchScore();
        }
        MatchScoreDto score = ai.score(candidateId, jobId, leveled);
        MatchScoreCacheEntry entry = cached.orElseGet(MatchScoreCacheEntry::new);
        entry.setCandidateId(candidateId);
        entry.setJobId(jobId);
        entry.setCvParsedAt(truncate(cvParsedAt));
        entry.setJobUpdatedAt(truncate(jobUpdatedAt));
        entry.setSkillsFingerprint(fingerprint);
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
    static String fingerprint(List<CandidateSkill> leveled) {
        if (leveled.isEmpty()) {
            return null;
        }
        String joined = leveled.stream()
                .map(skill -> skill.name().trim().toLowerCase(Locale.ROOT) + ":" + skill.level())
                .sorted(Comparator.naturalOrder())
                .collect(Collectors.joining("|"));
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
