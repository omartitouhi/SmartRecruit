package com.smartrecruit.dashboard.service;

import com.smartrecruit.dashboard.client.ApplicationServiceClient;
import com.smartrecruit.dashboard.client.ApplicationServiceClient.ApplicationStats;
import com.smartrecruit.dashboard.client.AuthServiceClient;
import com.smartrecruit.dashboard.client.AuthServiceClient.AccountStats;
import com.smartrecruit.dashboard.client.JobServiceClient;
import com.smartrecruit.dashboard.client.JobServiceClient.JobStats;
import com.smartrecruit.dashboard.client.Upstream;
import com.smartrecruit.dashboard.client.UserServiceClient;
import com.smartrecruit.dashboard.dto.CompanyStatsResponse;
import com.smartrecruit.dashboard.dto.GlobalStatsResponse;
import com.smartrecruit.dashboard.exception.ApiException;
import com.smartrecruit.dashboard.security.AuthenticatedUser;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;

import java.time.Duration;
import java.time.LocalDate;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import java.util.function.Function;

/**
 * BE-DASH-01 / BE-DASH-02 (enriched by EXT-DASH-01) — figures aggregated from the other services. Each source is best effort: when one is down
 * its values are null and the rest of the response is still returned.
 */
@Service
@RequiredArgsConstructor
public class StatsService {

    /** Steps of the hiring funnel, in order; withdrawn applications are left out (EXT-DASH-01). */
    static final List<String> FUNNEL = List.of("RECEIVED", "IN_REVIEW", "INTERVIEW", "ACCEPTED", "REJECTED");

    private static final Duration MARKET_CACHE = Duration.ofHours(1);

    private final AuthServiceClient authClient;
    private final UserServiceClient userClient;
    private final JobServiceClient jobClient;
    private final ApplicationServiceClient applicationClient;
    private final StatsCache cache;

    /** How long the figures are reused (BE-OPS-14); those missing a source are not kept. */
    @Value("${stats.cache-ttl}")
    private Duration statsTtl;

    public GlobalStatsResponse global(LocalDate from, LocalDate to) {
        return cache.get("global:" + from + ":" + to, GlobalStatsResponse.class, statsTtl, () -> readGlobal(from, to),
                stats -> stats.activeJobs() != null && stats.totalApplications() != null && stats.totalUsers() != null);
    }

    private GlobalStatsResponse readGlobal(LocalDate from, LocalDate to) {
        AccountStats accounts = Upstream.orNull(authClient::stats);
        JobStats jobs = Upstream.orNull(() -> jobClient.stats(null));
        ApplicationStats applications = Upstream.orNull(() -> applicationClient.stats(null, from, to));
        return new GlobalStatsResponse(
                from(jobs, JobStats::published),
                from(applications, ApplicationStats::total),
                from(accounts, AccountStats::total),
                from(accounts, AccountStats::byRole),
                from(applications, ApplicationStats::averageMatchScore),
                from(applications, StatsService::funnel),
                from(applications, ApplicationStats::averageDecisionDays),
                from(jobs, JobStats::closingSoon));
    }

    /** A recruiter only sees their own company (membership checked in user-service); admins see any. */
    public CompanyStatsResponse company(AuthenticatedUser caller, UUID companyId, LocalDate from, LocalDate to) {
        requireMember(caller, companyId);
        return cache.get("company:" + companyId + ":" + from + ":" + to, CompanyStatsResponse.class, statsTtl,
                () -> readCompany(companyId, from, to), stats -> stats.publishedJobs() != null && stats.applicationsReceived() != null);
    }

    private CompanyStatsResponse readCompany(UUID companyId, LocalDate from, LocalDate to) {
        JobStats jobs = Upstream.orNull(() -> jobClient.stats(companyId));
        ApplicationStats applications = Upstream.orNull(() -> applicationClient.stats(companyId, from, to));
        return new CompanyStatsResponse(
                from(jobs, JobStats::published),
                from(applications, ApplicationStats::total),
                from(applications, ApplicationStats::accepted),
                from(applications, ApplicationStats::acceptanceRate),
                from(applications, StatsService::funnel),
                from(applications, ApplicationStats::averageDecisionDays),
                from(applications, ApplicationStats::upcomingInterviews),
                from(jobs, JobStats::closingSoon));
    }

    /** BE-DASH-03: funnel of the company or of one of its offers; an offer of another company gives an empty funnel. */
    public ApplicationServiceClient.Funnel funnel(AuthenticatedUser caller, UUID companyId, UUID jobId) {
        requireMember(caller, companyId);
        return Upstream.call(() -> applicationClient.funnel(companyId, jobId));
    }

    /** BE-DASH-06, platform-wide. */
    public ApplicationServiceClient.Trends trends(LocalDate from, LocalDate to) {
        return readTrends(null, from, to);
    }

    /** BE-DASH-06: a recruiter only sees their own company. */
    public ApplicationServiceClient.Trends trends(AuthenticatedUser caller, UUID companyId, LocalDate from, LocalDate to) {
        requireMember(caller, companyId);
        return readTrends(companyId, from, to);
    }

    private ApplicationServiceClient.Trends readTrends(UUID companyId, LocalDate from, LocalDate to) {
        return cache.get("trends:" + companyId + ":" + from + ":" + to, ApplicationServiceClient.Trends.class, statsTtl,
                () -> Upstream.call(() -> applicationClient.trends(companyId, from, to)), trends -> true);
    }

    /** BE-DASH-05, kept one hour by place. */
    public JobServiceClient.Market market(String location) {
        String place = location == null ? "" : location.strip().toLowerCase(Locale.ROOT);
        return cache.get("market:" + place, JobServiceClient.Market.class, MARKET_CACHE,
                () -> Upstream.call(() -> jobClient.market(place)), market -> true);
    }

    private void requireMember(AuthenticatedUser caller, UUID companyId) {
        if (!"ADMIN".equals(caller.role())) {
            boolean member = Upstream.call(() -> userClient.companyOfMember(caller.id()))
                    .filter(company -> companyId.equals(company.id()))
                    .isPresent();
            if (!member) {
                throw new ApiException(HttpStatus.FORBIDDEN, "Accès refusé : vous n'appartenez pas à cette entreprise");
            }
        }
    }

    /** The five funnel steps in order, 0 for a step the source did not report. */
    private static Map<String, Long> funnel(ApplicationStats stats) {
        Map<String, Long> funnel = new LinkedHashMap<>();
        Map<String, Long> byStatus = stats.byStatus() == null ? Map.of() : stats.byStatus();
        FUNNEL.forEach(status -> funnel.put(status, byStatus.getOrDefault(status, 0L)));
        return funnel;
    }

    private static <S, T> T from(S source, Function<S, T> field) {
        return source == null ? null : field.apply(source);
    }
}
