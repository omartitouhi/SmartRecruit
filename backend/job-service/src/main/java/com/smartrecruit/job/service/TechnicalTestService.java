package com.smartrecruit.job.service;

import com.smartrecruit.job.client.ApplicationCountsClient;
import com.smartrecruit.job.client.CompanyDirectoryClient.CompanySummary;
import com.smartrecruit.job.dto.TechnicalTestDtos.MyTest;
import com.smartrecruit.job.dto.TechnicalTestDtos.OpenQuestion;
import com.smartrecruit.job.dto.TechnicalTestDtos.RunningTest;
import com.smartrecruit.job.dto.TechnicalTestDtos.TestDefinition;
import com.smartrecruit.job.dto.TechnicalTestDtos.TestResult;
import com.smartrecruit.job.dto.TechnicalTestDtos.TestState;
import com.smartrecruit.job.exception.ApiException;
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
import java.util.Collection;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;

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
    private final Clock clock;

    /** Creates or replaces the test; 409 once a candidate started it, so that everyone gets the same one. */
    public TestDefinition define(UUID recruiterId, UUID jobId, TestDefinition definition) {
        CompanySummary company = recruiterCompanies.requireMembership(recruiterId);
        String skill = definition.skill() == null || definition.skill().isBlank() ? null : definition.skill().strip();
        TechnicalTest test = new TechnicalTest(jobId, definition.durationMinutes(), definition.passScore(),
                skill, definition.questions().stream()
                .map(q -> new TechnicalTest.Question(UUID.randomUUID(), q.text().strip(), List.copyOf(q.options()), q.correct()))
                .toList());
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
                        attempt.getScore() != null && attempt.getScore() >= test.getPassScore(), attempt.getSubmittedAt()))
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
            Instant now = clock.instant();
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
                .map(q -> new OpenQuestion(q.id(), q.text(), q.options())).toList());
    }

    /** Grades the answers; 409 after the time limit, without a running attempt or when already submitted. */
    @Transactional
    public MyTest submit(UUID candidateId, UUID jobId, Map<UUID, Integer> answers) {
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
        attempt.setScore((int) Math.round(100.0 * right / test.getQuestions().size()));
        attempt.setSubmittedAt(now);
        attempts.save(attempt);
        events.publishEvent(new TestGraded(candidateId, jobId, test.getSkill(), attempt.getScore(), test.getPassScore()));
        return mine(test, attempt);
    }

    @Transactional
    public void eraseCandidate(UUID candidateId) {
        attempts.deleteByCandidateId(candidateId);
    }

    private MyTest mine(TechnicalTest test, TestAttempt attempt) {
        return new MyTest(test.getJobId(), test.getDurationMinutes(), test.getQuestions().size(), test.getPassScore(),
                attempt == null ? TestState.NOT_STARTED : stateOf(attempt), attempt == null ? null : attempt.getExpiresAt(),
                attempt == null ? null : attempt.getScore());
    }

    private TestState stateOf(TestAttempt attempt) {
        if (attempt.getSubmittedAt() != null) {
            return TestState.SUBMITTED;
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
