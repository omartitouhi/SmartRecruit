package com.smartrecruit.job.service;

import com.smartrecruit.job.client.CodeRunnerClient;
import com.smartrecruit.job.client.CodeRunnerClient.Result;
import com.smartrecruit.job.client.CodeRunnerClient.Status;
import com.smartrecruit.job.model.CodeSubmission;
import com.smartrecruit.job.model.CodeSubmission.Outcome;
import com.smartrecruit.job.model.CodeSubmission.Verdict;
import com.smartrecruit.job.model.CodingExercise;
import com.smartrecruit.job.model.CodingExercise.Case;
import com.smartrecruit.job.model.TechnicalTest;
import com.smartrecruit.job.model.TestAttempt;
import com.smartrecruit.job.repository.TechnicalTestRepository;
import com.smartrecruit.job.repository.TestAttemptRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.scheduling.annotation.Async;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.event.TransactionalEventListener;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.client.RestClientException;

import java.time.Clock;
import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;
import java.util.stream.IntStream;

/**
 * Grades the code handed in on its hidden cases (BE-CODE-03), after the candidate's request: running it takes a while.
 * What code-runner could not grade is tried again until it answers: an outage never costs a candidate their points.
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class CodeGradingService {

    /** Longer than any grading: past it, nobody is working on the attempt any more. */
    static final Duration ABANDONED_AFTER = Duration.ofMinutes(5);
    static final int OUTPUT_KEPT = 2000;

    private final TestAttemptRepository attempts;
    private final TechnicalTestRepository tests;
    private final CodeRunnerClient runner;
    private final ApplicationEventPublisher events;
    private final TransactionTemplate transaction;
    private final Clock clock;

    @Async
    @TransactionalEventListener
    public void onCodeSubmitted(CodeSubmitted event) {
        attempts.findById(event.attemptId()).ifPresent(this::grade);
    }

    /** Runs only while scheduling is enabled ({@code JobExpiryScheduler}, off in tests which call it directly). */
    @Scheduled(initialDelayString = "${jobs.grading.retry-interval:1m}", fixedDelayString = "${jobs.grading.retry-interval:1m}")
    public void retryAbandoned() {
        attempts.findByGradingTrueAndSubmittedAtBefore(clock.instant().minus(ABANDONED_AFTER)).forEach(this::grade);
    }

    /** The programs run outside any transaction: they may take minutes. */
    private void grade(TestAttempt attempt) {
        TechnicalTest test = tests.findById(attempt.getJobId()).orElse(null);
        if (test == null || !attempt.isGrading()) {
            return;
        }
        Map<UUID, CodingExercise> exercises = test.getExercises().stream()
                .collect(Collectors.toMap(CodingExercise::id, Function.identity()));
        List<CodeSubmission> graded;
        try {
            graded = attempt.getSubmissions().stream().map(s -> graded(s, exercises.get(s.exerciseId()))).toList();
        } catch (RestClientException e) {
            log.warn("Code of attempt {} not graded yet, will be tried again: {}", attempt.getId(), e.getMessage());
            return;
        }
        transaction.executeWithoutResult(status -> {
            // Another replica may have graded it meanwhile: the badge and the events must come once.
            if (attempts.finishGrading(attempt.getId()) == 1) {
                attempt.setGrading(false);
                complete(test, attempt, graded);
            }
        });
    }

    private CodeSubmission graded(CodeSubmission submission, CodingExercise exercise) {
        List<Case> cases = exercise.hiddenCases();
        List<Result> results = runner.run(submission.language(), submission.code(), cases.stream().map(Case::input).toList());
        return new CodeSubmission(submission.exerciseId(), submission.language(), submission.code(),
                IntStream.range(0, cases.size()).mapToObj(i -> outcome(cases.get(i), results.get(i))).toList());
    }

    private static Outcome outcome(Case expected, Result result) {
        Verdict verdict = result.status() != Status.OK ? Verdict.valueOf(result.status().name())
                : expected.accepts(result.stdout()) ? Verdict.PASSED : Verdict.WRONG;
        // The end of an error says what went wrong, the beginning of an answer is enough to compare it.
        String shown = verdict == Verdict.ERROR && !result.stderr().isBlank()
                ? result.stderr().substring(Math.max(0, result.stderr().length() - OUTPUT_KEPT))
                : result.stdout().substring(0, Math.min(result.stdout().length(), OUTPUT_KEPT));
        // PostgreSQL refuses this character in jsonb.
        return new Outcome(verdict, shown.replace("\0", ""), result.durationMs());
    }

    /**
     * Final score, in the caller's transaction: a question is worth one point, an exercise its points in proportion to the
     * hidden cases passed.
     */
    void complete(TechnicalTest test, TestAttempt attempt, List<CodeSubmission> graded) {
        Map<UUID, CodeSubmission> byExercise = graded.stream().collect(Collectors.toMap(CodeSubmission::exerciseId, Function.identity()));
        double earned = attempt.getRightAnswers();
        int total = test.getQuestions().size();
        for (CodingExercise exercise : test.getExercises()) {
            total += exercise.points();
            CodeSubmission submission = byExercise.get(exercise.id());
            if (submission != null) {
                earned += (double) exercise.points() * submission.passed() / exercise.hiddenCases().size();
            }
        }
        attempt.setSubmissions(graded);
        attempt.setScore((int) Math.round(100.0 * earned / total));
        attempts.save(attempt);
        events.publishEvent(new TestGraded(attempt.getCandidateId(), attempt.getJobId(), test.getSkill(), attempt.getScore(), test.getPassScore()));
    }
}
