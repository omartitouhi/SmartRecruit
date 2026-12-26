package com.smartrecruit.application.service;

import com.smartrecruit.application.dto.EvaluationRequest;
import com.smartrecruit.application.dto.EvaluationResponse;
import com.smartrecruit.application.dto.EvaluationSummary;
import com.smartrecruit.application.exception.ApiException;
import com.smartrecruit.application.model.Application;
import com.smartrecruit.application.model.EvaluationRecommendation;
import com.smartrecruit.application.model.Interview;
import com.smartrecruit.application.model.InterviewCriterion;
import com.smartrecruit.application.model.InterviewEvaluation;
import com.smartrecruit.application.model.InterviewStatus;
import com.smartrecruit.application.model.PipelineStage;
import com.smartrecruit.application.repository.InterviewEvaluationRepository;
import com.smartrecruit.application.security.AuthenticatedUser;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;

import java.time.Clock;
import java.time.Instant;
import java.util.Arrays;
import java.util.EnumMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;

/**
 * BE-INT-03 — interview evaluation grid. Each recruiter of the company owning the application records one
 * evaluation (scores 1..5 per {@link InterviewCriterion}, opinion, recommendation) once the interview is confirmed
 * or its time has passed; admins read the synthesis; the candidate never sees it.
 */
@Service
@RequiredArgsConstructor
public class InterviewEvaluationService {

    private static final List<Criterion> DEFAULT_GRID = Arrays.stream(InterviewCriterion.values())
            .map(criterion -> new Criterion(criterion.name(), criterion.label())).toList();

    public record Criterion(String key, String label) {
    }

    private final InterviewEvaluationRepository evaluations;
    private final ApplicationService applications;
    private final PipelineService pipelines;
    private final Clock clock;

    /** Creates or replaces the caller's evaluation; 403 other company, 409 interview not held, 400 invalid grid. */
    public InterviewEvaluation upsert(UUID recruiterId, UUID applicationId, EvaluationRequest request) {
        Application application = applications.findApplication(applicationId);
        applications.requireMemberOf(recruiterId, application.getCompanyId());
        Instant now = clock.instant();
        if (!evaluable(application.getInterview(), now)) {
            throw new ApiException(HttpStatus.CONFLICT,
                    "L'entretien doit être confirmé (ou passé) pour être évalué");
        }
        Map<String, Integer> scores = checkedScores(request.scores(), gridOf(application));
        InterviewEvaluation evaluation = evaluations.findByApplicationIdAndAuthorIdAndRound(applicationId, recruiterId,
                        application.round())
                .orElseGet(() -> InterviewEvaluation.builder().id(UUID.randomUUID()).applicationId(applicationId)
                        .authorId(recruiterId).round(application.round()).createdAt(now).build());
        evaluation.setScores(scores);
        evaluation.setOpinion(request.opinion().strip());
        evaluation.setRecommendation(request.recommendation());
        evaluation.setUpdatedAt(now);
        return evaluations.save(evaluation);
    }

    /**
     * Averages per criterion and overall, recommendation counts and every opinion of a round, the current one by default;
     * members and admins only.
     */
    public EvaluationSummary summary(AuthenticatedUser user, UUID applicationId, Integer askedRound) {
        Application application = applications.findApplication(applicationId);
        if (!"ADMIN".equals(user.role())) {
            applications.requireMemberOf(user.id(), application.getCompanyId());
        }
        int round = askedRound == null ? application.round() : askedRound;
        List<InterviewEvaluation> all = evaluations.findByApplicationIdAndRoundOrderByCreatedAtAsc(applicationId, round);
        // The grid of the stage may have changed since the first evaluations: what they scored stays readable.
        Map<String, String> grid = new LinkedHashMap<>();
        if (round == application.round()) {
            gridOf(application).forEach(criterion -> grid.put(criterion.key(), criterion.label()));
        }
        Set<String> current = Set.copyOf(grid.keySet());
        all.forEach(e -> e.getScores().keySet().forEach(key -> grid.putIfAbsent(key, label(key))));
        List<EvaluationSummary.CriterionAverage> criteria = grid.entrySet().stream()
                .map(c -> new EvaluationSummary.CriterionAverage(c.getKey(), c.getValue(),
                        average(all.stream().map(e -> e.getScores().get(c.getKey())).filter(Objects::nonNull).toList()),
                        current.contains(c.getKey())))
                .toList();
        Double overall = average(all.stream().flatMap(e -> e.getScores().values().stream()).toList());
        Map<EvaluationRecommendation, Long> recommendations = new EnumMap<>(EvaluationRecommendation.class);
        for (EvaluationRecommendation r : EvaluationRecommendation.values()) {
            recommendations.put(r, all.stream().filter(e -> e.getRecommendation() == r).count());
        }
        return new EvaluationSummary(applicationId, round, all.size(), criteria, overall, recommendations,
                all.stream().map(EvaluationResponse::from).toList());
    }

    /**
     * Confirmed interview (or planned directly, without status), or any non-cancelled interview whose time has
     * passed.
     */
    static boolean evaluable(Interview interview, Instant now) {
        if (interview == null || interview.getStatus() == InterviewStatus.CANCELLED) {
            return false;
        }
        boolean confirmed = interview.getStatus() == null || interview.getStatus() == InterviewStatus.CONFIRMED;
        boolean passed = interview.getScheduledAt() != null && !interview.getScheduledAt().isAfter(now);
        return confirmed || passed;
    }

    /** Criteria of the stage the application is in, else the default ones. */
    public List<Criterion> gridOf(Application application) {
        return pipelines.of(application.getCompanyId(), application.getJobId()).stageOf(application)
                .map(PipelineStage::criteria).filter(labels -> !labels.isEmpty())
                .map(labels -> labels.stream().map(label -> new Criterion(label, label)).toList())
                .orElse(DEFAULT_GRID);
    }

    private static String label(String key) {
        return DEFAULT_GRID.stream().filter(criterion -> criterion.key().equals(key)).map(Criterion::label).findFirst().orElse(key);
    }

    private static Map<String, Integer> checkedScores(Map<String, Integer> scores, List<Criterion> grid) {
        List<String> criteria = grid.stream().map(Criterion::key).toList();
        if (!scores.keySet().equals(Set.copyOf(criteria))) {
            throw new ApiException(HttpStatus.BAD_REQUEST,
                    "Notez chaque critère, et seulement eux : " + String.join(", ", criteria));
        }
        Map<String, Integer> ordered = new LinkedHashMap<>();
        for (String criterion : criteria) {
            Integer score = scores.get(criterion);
            if (score == null || score < 1 || score > 5) {
                throw new ApiException(HttpStatus.BAD_REQUEST, "Chaque critère se note de 1 à 5");
            }
            ordered.put(criterion, score);
        }
        return ordered;
    }

    private static Double average(List<Integer> values) {
        return values.isEmpty() ? null
                : Math.round(values.stream().mapToInt(Integer::intValue).average().orElseThrow() * 10) / 10.0;
    }
}
