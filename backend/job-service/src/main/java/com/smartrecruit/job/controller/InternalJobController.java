package com.smartrecruit.job.controller;

import com.smartrecruit.job.dto.InternalJobResponse;
import com.smartrecruit.job.dto.JobModerationRequest;
import com.smartrecruit.job.dto.JobResponse;
import com.smartrecruit.job.dto.JobStats;
import com.smartrecruit.job.dto.MarketStats;
import com.smartrecruit.job.exception.ApiException;
import com.smartrecruit.job.model.JobStatus;
import com.smartrecruit.job.repository.JobRepository;
import com.smartrecruit.job.repository.JobRepository.StatusCount;
import com.smartrecruit.job.service.JobModerationService;
import com.smartrecruit.job.service.JobReportService;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import java.time.Clock;
import java.time.Duration;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Locale;
import java.util.UUID;
import java.util.stream.Collectors;

/**
 * Backend-to-backend endpoints. {@code /internal/**} is not routed by the api-gateway and requires
 * a signed {@code SERVICE} identity.
 */
@RestController
@RequestMapping("/internal/v1/jobs")
@PreAuthorize("hasRole('SERVICE')")
@RequiredArgsConstructor
public class InternalJobController {

    private static final Duration MARKET_PERIOD = Duration.ofDays(90);

    private final JobRepository jobRepository;
    private final JobModerationService moderationService;
    private final JobReportService reportService;
    private final Clock clock;

    /** Identity and state of an offer, whatever its status. */
    @GetMapping("/{id}")
    public InternalJobResponse get(@PathVariable UUID id) {
        return jobRepository.findById(id).map(InternalJobResponse::from)
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "Offre introuvable"));
    }

    /** Offers per status, and published offers closing within 7 days (EXT-JOB-01), for one company or the platform. */
    @GetMapping("/stats")
    public JobStats stats(@RequestParam(required = false) UUID companyId) {
        List<StatusCount> counts = companyId == null
                ? jobRepository.countByStatus() : jobRepository.countByStatusForCompany(companyId);
        LocalDate today = LocalDate.ofInstant(clock.instant(), ZoneOffset.UTC);
        LocalDate inAWeek = today.plusDays(7);
        long closingSoon = companyId == null
                ? jobRepository.countClosingBetween(JobStatus.PUBLISHED, today, inAWeek)
                : jobRepository.countClosingBetweenForCompany(companyId, JobStatus.PUBLISHED, today, inAWeek);
        return JobStats.of(counts.stream().collect(Collectors.toMap(StatusCount::getStatus, StatusCount::getTotal)),
                closingSoon);
    }

    /** BE-DASH-05: skills, contracts and cities of the offers published in the last 90 days, for one place or all. */
    @GetMapping("/market")
    @Transactional(readOnly = true)
    public MarketStats market(@RequestParam(required = false) String location) {
        String place = location == null ? "" : location.strip().toLowerCase(Locale.ROOT);
        return MarketStats.of(jobRepository.findByPublishedAtGreaterThanEqualAndStatusIn(
                        clock.instant().minus(MARKET_PERIOD), List.of(JobStatus.PUBLISHED, JobStatus.CLOSED)).stream()
                .filter(job -> job.getLocation() != null && job.getLocation().toLowerCase(Locale.ROOT).contains(place) || place.isEmpty())
                .toList());
    }

    /** How many published offers refer to a site of a company, asked by user-service before deleting it (BE-COMP-13). */
    @GetMapping("/site-usage")
    public SiteUsage siteUsage(@RequestParam UUID siteId) {
        return new SiteUsage(jobRepository.countBySiteIdAndStatus(siteId, JobStatus.PUBLISHED));
    }

    public record SiteUsage(long publishedOffers) {
    }

    /** BE-ADMIN-04. */
    @GetMapping("/reports")
    public List<JobReportService.ReportedJob> reports() {
        return reportService.pending();
    }

    @PostMapping("/{id}/reports/dismissal")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void dismissReports(@PathVariable UUID id) {
        reportService.dismiss(id);
    }

    /** Withdraws an offer on behalf of an admin (dashboard-service) — BE-ADMIN-02. */
    @PatchMapping("/{id}/moderation")
    public JobResponse moderate(@PathVariable UUID id, @Valid @RequestBody JobModerationRequest request) {
        return moderationService.moderate(id, request.reason());
    }
}
