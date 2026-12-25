package com.smartrecruit.application.fairness;

import com.smartrecruit.application.client.CandidateGroupsClient;
import com.smartrecruit.application.client.CompanyDirectoryClient;
import com.smartrecruit.application.client.CompanyDirectoryClient.CompanySummary;
import com.smartrecruit.application.dto.MatchScoreDto;
import com.smartrecruit.application.exception.ApiException;
import com.smartrecruit.application.fairness.FairnessReport.Reviews;
import com.smartrecruit.application.fairness.FairnessStatistics.Row;
import com.smartrecruit.application.model.ApplicationStatus;
import com.smartrecruit.application.repository.ApplicationRepository;
import com.smartrecruit.application.security.AuthenticatedUser;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;

import java.time.Duration;
import java.time.Instant;
import java.util.HashSet;
import java.util.List;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;

/** BE-FAIR-02: do the scores and the decisions treat groups of candidates differently? */
@Service
@RequiredArgsConstructor
public class FairnessService {

    private static final Set<ApplicationStatus> INTERVIEWED = Set.of(ApplicationStatus.INTERVIEW, ApplicationStatus.ACCEPTED);
    private static final double SECONDS_PER_DAY = 86_400d;
    /** Stands for "no filter": a null UUID has no type for PostgreSQL. */
    private static final UUID ANY = new UUID(0, 0);

    private final ApplicationRepository applications;
    private final HumanReviewRepository reviews;
    private final CandidateGroupsClient groups;
    private final CompanyDirectoryClient companies;

    /** A recruiter sees their company (403 without one), an admin the whole platform; both can keep one offer. */
    public FairnessReport report(AuthenticatedUser user, UUID jobId, Instant from, Instant to) {
        UUID company = "ADMIN".equals(user.role()) ? ANY : companies.findByMember(user.id()).map(CompanySummary::id)
                .orElseThrow(() -> new ApiException(HttpStatus.FORBIDDEN, "Rejoignez d'abord une entreprise"));
        UUID job = jobId == null ? ANY : jobId;
        Set<UUID> interviewed = new HashSet<>(applications.fairnessReached(company, job, ANY, INTERVIEWED, from, to));
        List<Row> rows = applications.fairnessRows(company, job, ANY, ApplicationStatus.WITHDRAWN, from, to).stream()
                .map(row -> new Row((UUID) row[1], (ApplicationStatus) row[2], interviewed.contains((UUID) row[0]), (MatchScoreDto) row[3]))
                .toList();
        List<MatchScoreDto> scores = rows.stream().map(Row::score).filter(Objects::nonNull).toList();
        return new FairnessReport(rows.size(), scores.size(), scores.isEmpty() ? null : FairnessStatistics.average(scores),
                FairnessStatistics.MIN_GROUP,
                FairnessStatistics.dimensions(rows, groups.find(rows.stream().map(Row::candidateId).toList())),
                FairnessStatistics.engines(rows), reviews(reviews.inScope(company, job, ANY, ApplicationStatus.WITHDRAWN, from, to)));
    }

    private static Reviews reviews(List<HumanReview> asked) {
        List<HumanReview> answered = asked.stream().filter(HumanReview::answered).toList();
        return new Reviews(asked.size() - answered.size(), answered.size(),
                answered.stream().filter(review -> review.getOutcome() != HumanReview.Outcome.CONFIRMED).count(),
                answered.isEmpty() ? null : FairnessStatistics.round(answered.stream()
                        .mapToDouble(r -> Duration.between(r.getRequestedAt(), r.getAnsweredAt()).toSeconds() / SECONDS_PER_DAY)
                        .average().orElseThrow()));
    }
}
