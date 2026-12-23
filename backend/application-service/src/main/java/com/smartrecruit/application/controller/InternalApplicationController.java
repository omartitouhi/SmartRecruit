package com.smartrecruit.application.controller;

import com.smartrecruit.application.dto.ApplicationStatsResponse;
import com.smartrecruit.application.dto.FunnelStats;
import com.smartrecruit.application.dto.IdentityVisibility;
import com.smartrecruit.application.model.Application;
import com.smartrecruit.application.model.ApplicationStatus;
import com.smartrecruit.application.model.StatusHistoryEntry;
import com.smartrecruit.application.repository.ApplicationRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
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

    /**
     * BE-APP-09: is the candidate hidden from this company? True with an application under anonymous hiring that has
     * not reached INTERVIEW, unless another application already made them known to the company.
     */
    @GetMapping("/identity")
    @Transactional(readOnly = true)
    public IdentityVisibility identity(@RequestParam UUID candidateId, @RequestParam UUID companyId) {
        List<Application> made = applications.findByCandidateIdAndCompanyId(candidateId, companyId);
        boolean known = made.stream().anyMatch(application -> !application.identityHidden()
                && application.getStatus() != ApplicationStatus.WITHDRAWN);
        return new IdentityVisibility(!known && made.stream().anyMatch(Application::identityHidden));
    }

    /** BE-JOB-11: only a candidate with an active application may take the test of an offer. */
    @GetMapping("/applied")
    public Applied applied(@RequestParam UUID candidateId, @RequestParam UUID jobId) {
        return new Applied(applications.existsByJobIdAndCandidateIdAndStatusNot(jobId, candidateId, ApplicationStatus.WITHDRAWN));
    }

    public record Applied(boolean applied) {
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
