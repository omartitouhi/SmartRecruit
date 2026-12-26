package com.smartrecruit.application.controller;

import com.smartrecruit.application.dto.ApplicationStatsResponse;
import com.smartrecruit.application.dto.FunnelStats;
import com.smartrecruit.application.dto.IdentityVisibility;
import com.smartrecruit.application.dto.PipelineDtos.TestPassed;
import com.smartrecruit.application.dto.MatchScoreDto;
import com.smartrecruit.application.dto.TrendStats;
import com.smartrecruit.application.model.Application;
import com.smartrecruit.application.model.ApplicationSource;
import com.smartrecruit.application.model.ApplicationStatus;
import com.smartrecruit.application.model.StatusHistoryEntry;
import com.smartrecruit.application.repository.ApplicationRepository;
import com.smartrecruit.application.service.ApplicationService;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.OptionalDouble;
import java.util.Set;
import java.util.UUID;

/**
 * Backend-to-backend endpoints. {@code /internal/**} is not routed by the api-gateway and requires
 * a signed {@code SERVICE} identity.
 */
@RestController
@RequestMapping("/internal/v1/applications")
@PreAuthorize("hasRole('SERVICE')")
@RequiredArgsConstructor
public class InternalApplicationController {

    private static final Set<ApplicationStatus> DECIDED = Set.of(ApplicationStatus.ACCEPTED, ApplicationStatus.REJECTED);
    private static final double SECONDS_PER_DAY = 86_400d;

    private final ApplicationRepository applications;
    private final ApplicationService applicationService;
    private final Clock clock;

    /** Applications per job, withdrawn ones excluded; every requested job is present (0 when none). */
    @GetMapping("/counts")
    @Transactional(readOnly = true)
    public Map<UUID, Long> counts(@RequestParam List<UUID> jobIds) {
        Map<UUID, Long> counts = new LinkedHashMap<>();
        jobIds.forEach(jobId -> counts.put(jobId, 0L));
        if (!jobIds.isEmpty()) {
            applications.countByJob(jobIds, ApplicationStatus.WITHDRAWN)
                    .forEach(row -> counts.put((UUID) row[0], (Long) row[1]));
        }
        return counts;
    }

    /** BE-APP-09: is the candidate hidden from this company? */
    @GetMapping("/identity")
    @Transactional(readOnly = true)
    public IdentityVisibility identity(@RequestParam UUID candidateId, @RequestParam UUID companyId) {
        return new IdentityVisibility(applications.hiddenCandidates(companyId).contains(candidateId));
    }

    /** BE-APP-09: every candidate hidden from this company, left out of its talent search. */
    @GetMapping("/hidden-candidates")
    public Set<UUID> hiddenCandidates(@RequestParam UUID companyId) {
        return applications.hiddenCandidates(companyId);
    }

    /** BE-JOB-11: only a candidate with an active application may take the test of an offer. */
    @GetMapping("/applied")
    public Applied applied(@RequestParam UUID candidateId, @RequestParam UUID jobId) {
        return new Applied(applications.existsByJobIdAndCandidateIdAndStatusNot(jobId, candidateId, ApplicationStatus.WITHDRAWN));
    }

    public record Applied(boolean applied) {
    }

    /** BE-PIPE-04: a candidate passed the technical test of an offer; moves the application if the pipeline has a rule for it. */
    @PostMapping("/test-passed")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void testPassed(@Valid @RequestBody TestPassed passed) {
        applicationService.testPassed(passed.candidateId(), passed.jobId());
    }

    /** Bounds used when the dashboard asks for no period. */
    private static final Instant NO_START = Instant.EPOCH;
    private static final Instant NO_END = Instant.parse("9999-12-31T00:00:00Z");

    /**
     * Statistics over every application, or only those of {@code companyId} when given; with the decision delay
     * and the number of upcoming interviews (EXT-DASH-01). {@code from}/{@code to} (inclusive days, UTC) keep only
     * the applications made in that period; upcoming interviews are always counted from now.
     */
    @GetMapping("/stats")
    @Transactional(readOnly = true)
    public ApplicationStatsResponse stats(@RequestParam(required = false) UUID companyId,
                                          @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
                                          @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to) {
        Instant now = clock.instant();
        Instant start = from == null ? NO_START : from.atStartOfDay(ZoneOffset.UTC).toInstant();
        Instant end = to == null ? NO_END : to.plusDays(1).atStartOfDay(ZoneOffset.UTC).toInstant();
        if (companyId == null) {
            return ApplicationStatsResponse.from(applications.statusAndScore(ApplicationStatus.WITHDRAWN, start, end),
                    averageDecisionDays(applications.decidedBetween(DECIDED, start, end)),
                    applications.countUpcomingInterviews(ApplicationStatus.INTERVIEW, now));
        }
        return ApplicationStatsResponse.from(applications.statusAndScoreOfCompany(companyId, ApplicationStatus.WITHDRAWN, start, end),
                averageDecisionDays(applications.decidedOfCompanyBetween(companyId, DECIDED, start, end)),
                applications.countUpcomingInterviewsOfCompany(companyId, ApplicationStatus.INTERVIEW, now));
    }

    /** BE-DASH-03: funnel of a company, or of one of its offers; withdrawn applications are left out. */
    @GetMapping("/funnel")
    @Transactional(readOnly = true)
    public FunnelStats funnel(@RequestParam UUID companyId, @RequestParam(required = false) UUID jobId) {
        return FunnelStats.of(jobId == null
                ? applications.findByCompanyIdAndStatusNot(companyId, ApplicationStatus.WITHDRAWN)
                : applications.findByCompanyIdAndJobIdAndStatusNot(companyId, jobId, ApplicationStatus.WITHDRAWN));
    }

    /** Without a period, the last twelve months; five years at most. */
    private static final int TREND_MONTHS = 12;
    private static final int TREND_YEARS_MAX = 5;
    private static final UUID EVERY_COMPANY = new UUID(0, 0);

    /** BE-DASH-06: applications over time, time spent in each step and results by source; withdrawn ones are left out. */
    @GetMapping("/trends")
    @Transactional(readOnly = true)
    public TrendStats trends(@RequestParam(required = false) UUID companyId,
                             @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
                             @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to) {
        LocalDate last = to == null ? LocalDate.ofInstant(clock.instant(), ZoneOffset.UTC) : to;
        LocalDate oldest = last.minusYears(TREND_YEARS_MAX);
        LocalDate first = from == null ? last.minusMonths(TREND_MONTHS - 1L).withDayOfMonth(1) : from.isBefore(oldest) ? oldest : from;
        UUID company = companyId == null ? EVERY_COMPANY : companyId;
        Instant start = startOf(first);
        Instant end = startOf(last.plusDays(1));
        List<TrendStats.Row> rows = applications.trendRows(company, EVERY_COMPANY, ApplicationStatus.WITHDRAWN, start, end).stream()
                .map(row -> new TrendStats.Row((UUID) row[0], (Instant) row[1], (ApplicationSource) row[2], (ApplicationStatus) row[3],
                        row[4] == null ? null : ((MatchScoreDto) row[4]).getScore())).toList();
        List<TrendStats.Change> changes = applications.trendHistory(company, EVERY_COMPANY, ApplicationStatus.WITHDRAWN, start, end).stream()
                .map(row -> new TrendStats.Change((UUID) row[0], (ApplicationStatus) row[1], (Instant) row[2])).toList();
        Instant before = startOf(first.minusDays(ChronoUnit.DAYS.between(first, last) + 1));
        return TrendStats.of(first, last, rows, changes,
                applications.trendCount(company, EVERY_COMPANY, ApplicationStatus.WITHDRAWN, before, start));
    }

    private static Instant startOf(LocalDate day) {
        return day.atStartOfDay(ZoneOffset.UTC).toInstant();
    }

    /** Mean days from {@code appliedAt} to the first ACCEPTED/REJECTED history entry, 1 decimal; null when none. */
    static Double averageDecisionDays(List<Application> decided) {
        OptionalDouble average = decided.stream()
                .map(InternalApplicationController::decisionDays)
                .flatMap(Optional::stream)
                .mapToDouble(Double::doubleValue)
                .average();
        return average.isPresent() ? Math.round(average.getAsDouble() * 10) / 10.0 : null;
    }

    private static Optional<Double> decisionDays(Application application) {
        if (application.getAppliedAt() == null) {
            return Optional.empty();
        }
        return application.getStatusHistory().stream()
                .filter(entry -> DECIDED.contains(entry.getStatus()))
                .map(StatusHistoryEntry::getChangedAt)
                .filter(Objects::nonNull)
                .findFirst()
                .map(decidedAt -> Duration.between(application.getAppliedAt(), decidedAt).toSeconds() / SECONDS_PER_DAY);
    }
}
