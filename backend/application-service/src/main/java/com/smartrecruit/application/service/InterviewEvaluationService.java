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

    private static final List<String> CRITERIA = Arrays.stream(InterviewCriterion.values()).map(Enum::name).toList();

    private final InterviewEvaluationRepository evaluations;
    private final ApplicationService applications;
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
        Map<String, Integer> scores = checkedScores(request.scores());
        InterviewEvaluation evaluation = evaluations.findByApplicationIdAndAuthorId(applicationId, recruiterId)
                .orElseGet(() -> InterviewEvaluation.builder().id(UUID.randomUUID()).applicationId(applicationId)
                        .authorId(recruiterId).createdAt(now).build());
        evaluation.setScores(scores);
        evaluation.setOpinion(request.opinion().strip());
        evaluation.setRecommendation(request.recommendation());
        evaluation.setUpdatedAt(now);
        return evaluations.save(evaluation);
    }

    /** Averages per criterion and overall, recommendation counts and every opinion; members and admins only. */
    public EvaluationSummary summary(AuthenticatedUser user, UUID applicationId) {
        Application application = applications.findApplication(applicationId);
        if (!"ADMIN".equals(user.role())) {
            applications.requireMemberOf(user.id(), application.getCompanyId());
        }
        List<InterviewEvaluation> all = evaluations.findByApplicationIdOrderByCreatedAtAsc(applicationId);
        List<EvaluationSummary.CriterionAverage> criteria = Arrays.stream(InterviewCriterion.values())
                .map(c -> new EvaluationSummary.CriterionAverage(c.name(), c.label(),
                        average(all.stream().map(e -> e.getScores().get(c.name())).toList())))
                .toList();
        Double overall = average(all.stream().flatMap(e -> CRITERIA.stream().map(e.getScores()::get)).toList());
        Map<EvaluationRecommendation, Long> recommendations = new EnumMap<>(EvaluationRecommendation.class);
        for (EvaluationRecommendation r : EvaluationRecommendation.values()) {
            recommendations.put(r, all.stream().filter(e -> e.getRecommendation() == r).count());
        }
        return new EvaluationSummary(applicationId, all.size(), criteria, overall, recommendations,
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

    private static Map<String, Integer> checkedScores(Map<String, Integer> scores) {
        if (!scores.keySet().equals(Set.copyOf(CRITERIA))) {
            throw new ApiException(HttpStatus.BAD_REQUEST,
                    "Notez chaque critère, et seulement eux : " + String.join(", ", CRITERIA));
        }
        Map<String, Integer> ordered = new LinkedHashMap<>();
        for (String criterion : CRITERIA) {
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
