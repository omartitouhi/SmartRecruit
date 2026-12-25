package com.smartrecruit.job.service;

import com.smartrecruit.job.client.ApplicationCountsClient;
import com.smartrecruit.job.client.CompanyDirectoryClient.CompanySummary;
import com.smartrecruit.job.dto.CodeDtos.CodeAnswer;
import com.smartrecruit.job.dto.CodeDtos.ExerciseDefinition;
import com.smartrecruit.job.dto.CodeDtos.OpenExercise;
import com.smartrecruit.job.dto.CodeDtos.ReviewedCase;
import com.smartrecruit.job.dto.CodeDtos.ReviewedExercise;
import com.smartrecruit.job.dto.CodeDtos.RunOutcome;
import com.smartrecruit.job.dto.CodeDtos.RunRequest;
import com.smartrecruit.job.dto.CodeDtos.TryRequest;
import com.smartrecruit.job.dto.TechnicalTestDtos.MyTest;
import com.smartrecruit.job.dto.TechnicalTestDtos.OpenQuestion;
import com.smartrecruit.job.dto.TechnicalTestDtos.RunningTest;
import com.smartrecruit.job.dto.TechnicalTestDtos.TestDefinition;
import com.smartrecruit.job.dto.TechnicalTestDtos.TestResult;
import com.smartrecruit.job.dto.TechnicalTestDtos.TestState;
import com.smartrecruit.job.exception.ApiException;
import com.smartrecruit.job.model.CodeLanguage;
import com.smartrecruit.job.model.CodeSubmission;
import com.smartrecruit.job.model.CodingExercise;
import com.smartrecruit.job.model.Job;
import com.smartrecruit.job.model.TechnicalTest;
import com.smartrecruit.job.model.TestAttempt;
import com.smartrecruit.job.repository.TechnicalTestRepository;
import com.smartrecruit.job.repository.TestAttemptRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.client.RestClientException;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;
import java.util.stream.IntStream;

/** Timed technical tests (BE-JOB-11): the clock and the grading are on the server, one attempt per candidate. */
@Service
@RequiredArgsConstructor
public class TechnicalTestService {

    /** Time for the answers sent at the last second to arrive. */
    static final Duration GRACE = Duration.ofSeconds(5);

    private final TechnicalTestRepository tests;
    private final TestAttemptRepository attempts;
    private final JobService jobService;
    private final TransactionTemplate transaction;
    private final RecruiterCompanies recruiterCompanies;
    private final ApplicationCountsClient applications;
    private final ApplicationEventPublisher events;
    private final CodeRunService runs;
    private final CodeGradingService grading;
    private final Clock clock;

    /** Creates or replaces the test; 409 once a candidate started it, so that everyone gets the same one. */
    public TestDefinition define(UUID recruiterId, UUID jobId, TestDefinition definition) {
        CompanySummary company = recruiterCompanies.requireMembership(recruiterId);
        String skill = definition.skill() == null || definition.skill().isBlank() ? null : definition.skill().strip();
        TechnicalTest test = new TechnicalTest(jobId, definition.durationMinutes(), definition.passScore(),
                skill, definition.questions().stream()
                .map(q -> new TechnicalTest.Question(UUID.randomUUID(), q.text().strip(), List.copyOf(q.options()), q.correct()))
                .toList(), definition.exercises().stream().map(ExerciseDefinition::toModel).toList());
        return transaction.execute(status -> {
            Job job = jobService.ownedJob(jobId, company.id());
            requireNotStarted(jobId);
            TestDefinition saved = TestDefinition.from(test);
            if (tests.findById(jobId).map(TestDefinition::from).filter(saved::equals).isEmpty()) {
                jobService.scheduledOfferChanged(job, company, recruiterId);
            }
            tests.save(test);
            return saved;
        });
    }

    public TestDefinition definition(UUID recruiterId, UUID jobId) {
        requireOwnJob(recruiterId, jobId);
        return TestDefinition.from(test(jobId));
    }

    public void delete(UUID recruiterId, UUID jobId) {
        CompanySummary company = recruiterCompanies.requireMembership(recruiterId);
        transaction.executeWithoutResult(status -> {
            Job job = jobService.ownedJob(jobId, company.id());
            requireNotStarted(jobId);
            if (tests.existsById(jobId)) {
                tests.deleteById(jobId);
                jobService.scheduledOfferChanged(job, company, recruiterId);
            }
        });
    }

    public List<TestResult> results(UUID recruiterId, UUID jobId) {
        requireOwnJob(recruiterId, jobId);
        TechnicalTest test = tests.findById(jobId).orElse(null);
        return test == null ? List.of() : attempts.findByJobId(jobId).stream()
                .map(attempt -> new TestResult(attempt.getCandidateId(), stateOf(attempt), attempt.getScore(),
                        attempt.getScore() != null && attempt.getScore() >= test.getPassScore(), attempt.getSubmittedAt(),
                        !attempt.getSubmissions().isEmpty()))
                .toList();
    }

    /** Tests of these offers with the state of the candidate's attempt; offers without a test are left out. */
    public List<MyTest> mine(UUID candidateId, Collection<UUID> jobIds) {
        Map<UUID, TestAttempt> made = attempts.findByCandidateId(candidateId).stream()
                .collect(Collectors.toMap(TestAttempt::getJobId, Function.identity()));
        return tests.findAllById(jobIds).stream().map(test -> mine(test, made.get(test.getJobId()))).toList();
    }

    /** Starts the clock, or returns the running attempt with its remaining time; 403 without an application. */
    public RunningTest start(UUID candidateId, UUID jobId) {
        TechnicalTest test = test(jobId);
        requireApplied(candidateId, jobId);
        TestAttempt attempt = attempts.findByJobIdAndCandidateId(jobId, candidateId).orElseGet(() -> {
            // As the database keeps it: resuming gives back the very same time, which names the draft in the browser.
            Instant now = clock.instant().truncatedTo(ChronoUnit.MILLIS);
            try {
                return attempts.saveAndFlush(TestAttempt.builder().id(UUID.randomUUID()).jobId(jobId).candidateId(candidateId)
                        .startedAt(now).expiresAt(now.plus(Duration.ofMinutes(test.getDurationMinutes()))).build());
            } catch (DataIntegrityViolationException e) {
                throw new ApiException(HttpStatus.CONFLICT, "Ce test vient d'être démarré : rechargez la page");
            }
        });
        if (stateOf(attempt) != TestState.IN_PROGRESS) {
            throw new ApiException(HttpStatus.CONFLICT, "Vous avez déjà passé ce test");
        }
        return new RunningTest(jobId, attempt.getExpiresAt(), test.getQuestions().stream()
                .map(q -> new OpenQuestion(q.id(), q.text(), q.options())).toList(),
                test.getExercises().stream().map(OpenExercise::from).toList());
    }

    /** Grades the answers, the code a little later (BE-CODE-03); 409 after the time limit, without a running attempt or when already submitted. */
    @Transactional
    public MyTest submit(UUID candidateId, UUID jobId, Map<UUID, Integer> answers, List<CodeAnswer> code) {
        TechnicalTest test = test(jobId);
        TestAttempt attempt = attempts.findByJobIdAndCandidateId(jobId, candidateId)
                .orElseThrow(() -> new ApiException(HttpStatus.CONFLICT, "Démarrez d'abord le test"));
        if (attempt.getSubmittedAt() != null) {
            throw new ApiException(HttpStatus.CONFLICT, "Vous avez déjà passé ce test");
        }
        Instant now = clock.instant();
        if (now.isAfter(attempt.getExpiresAt().plus(GRACE))) {
            throw new ApiException(HttpStatus.CONFLICT, "Le temps imparti est écoulé");
        }
        long right = test.getQuestions().stream()
                .filter(question -> Integer.valueOf(question.correct()).equals(answers.get(question.id()))).count();
        attempt.setRightAnswers((int) right);
        attempt.setSubmittedAt(now);
        if (test.getExercises().isEmpty()) {
            grading.complete(test, attempt, List.of());
        } else {
            attempt.setSubmissions(submissions(test, code == null ? List.of() : code));
            attempt.setGrading(true);
            attempts.save(attempt);
            events.publishEvent(new CodeSubmitted(attempt.getId()));
        }
        return mine(test, attempt);
    }

    /** Runs the candidate's code during their attempt, on the visible examples or on their own input (BE-CODE-02). */
    public List<RunOutcome> run(UUID candidateId, UUID jobId, RunRequest request) {
        CodingExercise exercise = exercise(test(jobId), request.answer());
        TestAttempt attempt = attempts.findByJobIdAndCandidateId(jobId, candidateId)
                .orElseThrow(() -> new ApiException(HttpStatus.CONFLICT, "Démarrez d'abord le test"));
        if (stateOf(attempt) != TestState.IN_PROGRESS) {
            throw new ApiException(HttpStatus.CONFLICT, "Ce test est terminé");
        }
        CodeLanguage language = request.answer().language();
        String code = request.answer().code();
        return request.input() != null ? runs.free(candidateId, language, code, List.of(request.input()))
                : runs.compared(candidateId, language, code, exercise.visibleCases());
    }

    /** Free run for the hiring team, which checks its own solution. */
    public List<RunOutcome> tryOut(UUID recruiterId, TryRequest request) {
        recruiterCompanies.requireMembership(recruiterId);
        return runs.free(recruiterId, request.language(), request.code(), request.inputs());
    }

    /** Code handed in by a candidate, with the outcome of each hidden case. */
    public List<ReviewedExercise> submissions(UUID recruiterId, UUID jobId, UUID candidateId) {
        requireOwnJob(recruiterId, jobId);
        TechnicalTest test = test(jobId);
        TestAttempt attempt = attempts.findByJobIdAndCandidateId(jobId, candidateId)
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "Ce candidat n'a pas passé le test"));
        Map<UUID, CodeSubmission> handedIn = attempt.getSubmissions().stream()
                .collect(Collectors.toMap(CodeSubmission::exerciseId, Function.identity()));
        return test.getExercises().stream().map(exercise -> review(exercise, handedIn.get(exercise.id()))).toList();
    }

    @Transactional
    public void eraseCandidate(UUID candidateId) {
        attempts.deleteByCandidateId(candidateId);
    }

    private static ReviewedExercise review(CodingExercise exercise, CodeSubmission submission) {
        if (submission == null) {
            return new ReviewedExercise(exercise.id(), exercise.title(), exercise.points(), null, null, List.of());
        }
        List<CodingExercise.Case> cases = exercise.hiddenCases();
        List<CodeSubmission.Outcome> outcomes = submission.outcomes() == null ? List.of() : submission.outcomes();
        return new ReviewedExercise(exercise.id(), exercise.title(), exercise.points(), submission.language(), submission.code(),
                IntStream.range(0, outcomes.size()).mapToObj(i -> new ReviewedCase(cases.get(i).input(), cases.get(i).expected(),
                        outcomes.get(i).verdict(), outcomes.get(i).output(), outcomes.get(i).durationMs())).toList());
    }

    /** The code of each exercise, once each; an empty editor counts as an exercise left out. */
    private static List<CodeSubmission> submissions(TechnicalTest test, List<CodeAnswer> answers) {
        Map<UUID, CodeSubmission> byExercise = new LinkedHashMap<>();
        for (CodeAnswer answer : answers) {
            exercise(test, answer);
            if (!answer.code().isBlank()) {
                byExercise.put(answer.exerciseId(), new CodeSubmission(answer.exerciseId(), answer.language(),
                        // PostgreSQL refuses this character in jsonb.
                        answer.code().replace("\0", ""), null));
            }
        }
        return List.copyOf(byExercise.values());
    }

    private static CodingExercise exercise(TechnicalTest test, CodeAnswer answer) {
        CodingExercise exercise = test.getExercises().stream().filter(e -> e.id().equals(answer.exerciseId())).findFirst()
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "Exercice introuvable"));
        if (!exercise.languages().contains(answer.language())) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "Ce langage n'est pas proposé pour cet exercice");
        }
        return exercise;
    }

    private MyTest mine(TechnicalTest test, TestAttempt attempt) {
        return new MyTest(test.getJobId(), test.getDurationMinutes(), test.getQuestions().size(),
                test.getExercises().size(), test.getPassScore(),
                attempt == null ? TestState.NOT_STARTED : stateOf(attempt), attempt == null ? null : attempt.getExpiresAt(),
                attempt == null ? null : attempt.getScore());
    }

    private TestState stateOf(TestAttempt attempt) {
        if (attempt.getSubmittedAt() != null) {
            return attempt.isGrading() ? TestState.GRADING : TestState.SUBMITTED;
        }
        return clock.instant().isAfter(attempt.getExpiresAt()) ? TestState.EXPIRED : TestState.IN_PROGRESS;
    }

    private TechnicalTest test(UUID jobId) {
        return tests.findById(jobId).orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "Cette offre n'a pas de test"));
    }

    private void requireNotStarted(UUID jobId) {
        if (attempts.existsByJobId(jobId)) {
            throw new ApiException(HttpStatus.CONFLICT, "Un candidat a déjà passé ce test : il ne peut plus changer");
        }
    }

    private void requireOwnJob(UUID recruiterId, UUID jobId) {
        jobService.ownedJob(jobId, recruiterCompanies.requireCompanyId(recruiterId));
    }

    private void requireApplied(UUID candidateId, UUID jobId) {
        boolean applied;
        try {
            applied = applications.hasApplied(candidateId, jobId);
        } catch (RestClientException e) {
            throw new ApiException(HttpStatus.SERVICE_UNAVAILABLE, "Le service candidatures est temporairement indisponible");
        }
        if (!applied) {
            throw new ApiException(HttpStatus.FORBIDDEN, "Postulez d'abord à cette offre");
        }
    }
}
