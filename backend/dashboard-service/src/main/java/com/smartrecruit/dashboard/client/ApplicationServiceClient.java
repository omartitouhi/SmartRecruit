package com.smartrecruit.dashboard.client;

import com.smartrecruit.dashboard.security.InternalIdentityVerifier;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;

import java.time.Clock;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

/** application-service internals ({@code /internal/v1/applications}). Calls throw RestClientException on failure. */
@Component
public class ApplicationServiceClient {

    /**
     * {@code averageMatchScore}, {@code acceptanceRate} and {@code averageDecisionDays} are null when nothing can be
     * averaged yet; {@code averageDecisionDays} and {@code upcomingInterviews} come from EXT-DASH-01.
     */
    public record ApplicationStats(long total, Map<String, Long> byStatus, Double averageMatchScore, long accepted,
                                   long decided, Double acceptanceRate, Double averageDecisionDays,
                                   Long upcomingInterviews) {
    }

    /** BE-DASH-03; {@code conversionRate} 0..1 from the previous step, null when it cannot be computed. */
    public record FunnelStep(String status, long reached, Double conversionRate) {
    }

    public record Funnel(List<FunnelStep> steps, long rejected, Double averageTimeToHireDays) {
    }

    /** BE-DASH-06; {@code previousReceived}: the period of the same length just before. */
    public record Trends(LocalDate from, LocalDate to, String unit, long received, long previousReceived, List<TrendPoint> points,
                         List<StepTime> steps, List<SourceResult> sources) {
    }

    public record TrendPoint(LocalDate start, long received) {
    }

    /** {@code averageDays} is null when no application left the step yet. */
    public record StepTime(String status, Double averageDays, long left) {
    }

    /** {@code source} is null for the applications made before it was recorded. */
    public record SourceResult(String source, long received, long interviews, long hired, Double averageScore) {
    }

    private final RestClient client;

    public ApplicationServiceClient(ServiceEndpointsProperties endpoints, InternalIdentityVerifier signer,
                                    Clock clock) {
        this.client = ServiceRestClients.create(endpoints.applicationServiceUri(), signer, clock);
    }

    public Funnel funnel(UUID companyId, UUID jobId) {
        return client.get()
                .uri(uri -> uri.path("/internal/v1/applications/funnel").queryParam("companyId", companyId)
                        .queryParamIfPresent("jobId", Optional.ofNullable(jobId)).build())
                .retrieve()
                .body(Funnel.class);
    }

    /** @param companyId null means platform-wide; without {@code from}, the last twelve months */
    public Trends trends(UUID companyId, LocalDate from, LocalDate to) {
        return client.get()
                .uri(uri -> uri.path("/internal/v1/applications/trends").queryParamIfPresent("companyId", Optional.ofNullable(companyId))
                        .queryParamIfPresent("from", Optional.ofNullable(from)).queryParamIfPresent("to", Optional.ofNullable(to)).build())
                .retrieve()
                .body(Trends.class);
    }

    /** @param companyId restricts the statistics to one company; null means platform-wide; from/to: application dates, inclusive */
    public ApplicationStats stats(UUID companyId, LocalDate from, LocalDate to) {
        return client.get()
                .uri(uri -> {
                    uri.path("/internal/v1/applications/stats");
                    if (companyId != null) {
                        uri.queryParam("companyId", companyId);
                    }
                    if (from != null) {
                        uri.queryParam("from", from);
                    }
                    if (to != null) {
                        uri.queryParam("to", to);
                    }
                    return uri.build();
                })
                .retrieve()
                .body(ApplicationStats.class);
    }
}
