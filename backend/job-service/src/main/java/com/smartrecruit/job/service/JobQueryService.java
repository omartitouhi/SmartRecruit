package com.smartrecruit.job.service;

import com.smartrecruit.job.client.ApplicationCountsClient;
import com.smartrecruit.job.client.CompanyDirectoryClient;
import com.smartrecruit.job.dto.JobFacets;
import com.smartrecruit.job.dto.JobResponse;
import com.smartrecruit.job.dto.JobSummaryResponse;
import com.smartrecruit.job.dto.PageResponse;
import com.smartrecruit.job.exception.ApiException;
import com.smartrecruit.job.model.Job;
import com.smartrecruit.job.model.JobStatus;
import com.smartrecruit.job.repository.JobRepository;
import com.smartrecruit.job.repository.JobSpecifications;
import com.smartrecruit.job.search.SearchIndex;
import com.smartrecruit.job.security.AuthenticatedUser;
import jakarta.persistence.EntityManager;
import jakarta.persistence.Tuple;
import jakarta.persistence.criteria.CriteriaBuilder;
import jakarta.persistence.criteria.CriteriaQuery;
import jakarta.persistence.criteria.Expression;
import jakarta.persistence.criteria.Path;
import jakarta.persistence.criteria.Root;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.client.RestClientException;

import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;

/**
 * Read side of the offers: search (BE-JOB-04) and a recruiter's own listing (BE-JOB-05). What a caller
 * may see depends on the role: candidates and recruiters browsing see published offers only, admins
 * see every status, a recruiter sees every status of their own company with {@code companyId=me}.
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class JobQueryService {

    private static final String ME = "me";
    private static final int MAX_FACETS = 10;

    /** Newest publication first; drafts (no publication date) last; id keeps pages stable. */
    private static final Sort NEWEST_FIRST =
            Sort.by(Sort.Order.desc("publishedAt").nullsLast(), Sort.Order.desc("updatedAt"), Sort.Order.asc("id"));

    private final JobRepository jobRepository;
    private final CompanyDirectoryClient companyClient;
    private final ApplicationCountsClient countsClient;
    private final RecruiterCompanies recruiterCompanies;
    private final TransactionTemplate transaction;
    private final SavedJobService savedJobs;
    private final SearchIndex index;
    private final EntityManager entities;

    public PageResponse<JobSummaryResponse> search(AuthenticatedUser user, JobSearchCriteria criteria, int page, int size) {
        boolean mine = isMine(criteria);
        Optional<Specification<Job>> scope = scope(user, criteria);
        if (scope.isEmpty()) {
            return new PageResponse<>(List.of(), page, size, 0, 0);
        }
        Optional<List<UUID>> ranked = ranked(criteria);
        Specification<Job> filter = filters(criteria).and(mentioning(criteria, ranked)).and(scope.get());
        // Admins and a company's own listing may read why an offer was moderated.
        boolean withModerationReason = mine || "ADMIN".equals(user.role());
        PageRequest paging = PageRequest.of(page, size, NEWEST_FIRST);
        Page<JobResponse> found = transaction.execute(status ->
                ranked.map(ids -> bestFirst(filter, ids, paging)).orElseGet(() -> jobRepository.findAll(filter, paging))
                        .map(job -> JobResponse.from(job, withModerationReason)));

        Map<UUID, String> companyNames = companyNames(found.getContent());
        Map<UUID, Long> counts = mine ? applicationCounts(found.getContent()) : null;
        Set<UUID> saved = savedJobIds(user, found.getContent());
        return PageResponse.of(found, job -> new JobSummaryResponse(job, companyNames.get(job.getCompanyId()),
                counts == null ? null : counts.getOrDefault(job.getId(), 0L),
                saved == null ? null : saved.contains(job.getId())));
    }

    /** BE-OPS-15: cities (the 10 most frequent), contracts and levels of the offers {@link #search} finds. */
    public JobFacets facets(AuthenticatedUser user, JobSearchCriteria criteria) {
        Optional<Specification<Job>> scope = scope(user, criteria);
        if (scope.isEmpty()) {
            return new JobFacets(List.of(), List.of(), List.of());
        }
        Specification<Job> common = mentioning(criteria, ranked(criteria)).and(scope.get());
        return transaction.execute(status -> new JobFacets(
                count("location", filters(criteria.withoutLocation()).and(common)),
                count("contractType", filters(criteria.withoutContractType()).and(common)),
                count("experienceLevel", filters(criteria.withoutExperienceLevel()).and(common))));
    }

    private List<JobFacets.Facet> count(String field, Specification<Job> filter) {
        CriteriaBuilder cb = entities.getCriteriaBuilder();
        CriteriaQuery<Tuple> query = cb.createTupleQuery();
        Root<Job> job = query.from(Job.class);
        Path<Object> value = job.get(field);
        Expression<Long> total = cb.count(job);
        query.multiselect(value, total).where(cb.isNotNull(value), filter.toPredicate(job, query, cb))
                .groupBy(value).orderBy(cb.desc(total), cb.asc(value));
        return entities.createQuery(query).setMaxResults(MAX_FACETS).getResultList().stream()
                .map(row -> new JobFacets.Facet(row.get(0).toString(), row.get(1, Long.class))).toList();
    }

    /**
     * The offers best placed by the index first; those only the database found follow, newest first.
     * shortcut: loads the matching offers without their collections to sort them, fine for some thousands of matches.
     */
    private Page<Job> bestFirst(Specification<Job> filter, List<UUID> ids, PageRequest paging) {
        Map<UUID, Integer> rank = new HashMap<>();
        ids.forEach(id -> rank.put(id, rank.size()));
        List<Job> found = jobRepository.findAll(filter, NEWEST_FIRST).stream()
                .sorted(Comparator.comparing(job -> rank.getOrDefault(job.getId(), Integer.MAX_VALUE))).toList();
        int from = (int) Math.min(paging.getOffset(), found.size());
        return new PageImpl<>(found.subList(from, Math.min(from + paging.getPageSize(), found.size())), paging, found.size());
    }

    private Optional<List<UUID>> ranked(JobSearchCriteria criteria) {
        return isGiven(criteria.keyword()) ? index.matching(criteria.keyword().strip()) : Optional.empty();
    }

    /** The index is only trusted to add offers: one changed a second ago is still found by its exact words. */
    private static Specification<Job> mentioning(JobSearchCriteria criteria, Optional<List<UUID>> ranked) {
        if (!isGiven(criteria.keyword())) {
            return Specification.unrestricted();
        }
        Specification<Job> exact = JobSpecifications.mentions(criteria.keyword());
        return ranked.map(ids -> exact.or(JobSpecifications.isOneOf(ids))).orElse(exact);
    }

    private static boolean isMine(JobSearchCriteria criteria) {
        return criteria.companyId() != null && ME.equalsIgnoreCase(criteria.companyId().strip());
    }

    /** What the caller may see; empty for a recruiter without company asking for their own offers. */
    private Optional<Specification<Job>> scope(AuthenticatedUser user, JobSearchCriteria criteria) {
        if (!isMine(criteria)) {
            return Optional.of(visibility(user, criteria));
        }
        return ownCompanyId(user).map(company -> criteria.status() == null ? JobSpecifications.ownedBy(company)
                : JobSpecifications.ownedBy(company).and(JobSpecifications.hasStatus(criteria.status())));
    }

    /**
     * One offer. Published offers are public; any other status exists only for admins and the owning
     * company, everybody else gets 404 as if it did not exist.
     */
    public JobSummaryResponse get(AuthenticatedUser user, UUID jobId) {
        // The reasons are only ever present on non-published offers, which are only served to owner/admin below.
        JobResponse job = transaction.execute(status -> jobRepository.findById(jobId)
                        .map(found -> JobResponse.from(found, true)))
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "Offre introuvable"));
        requireVisible(user, job.getStatus(), job.getCompanyId());
        if (job.getStatus() == JobStatus.PUBLISHED
                && job.getScreeningQuestions().stream().anyMatch(question -> question.expectedAnswer() != null)
                && !mayViewUnpublished(user, job.getCompanyId())) {
            job.withoutExpectedAnswers();
        }
        Set<UUID> saved = savedJobIds(user, List.of(job));
        return new JobSummaryResponse(job, companyNames(List.of(job)).get(job.getCompanyId()), null,
                saved == null ? null : saved.contains(job.getId()));
    }

    /** Same rule as {@link #get}, for what is served apart from the offer such as its cover (BE-JOB-23). */
    void requireVisible(AuthenticatedUser user, UUID jobId) {
        Job job = jobRepository.findById(jobId)
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "Offre introuvable"));
        requireVisible(user, job.getStatus(), job.getCompanyId());
    }

    private void requireVisible(AuthenticatedUser user, JobStatus status, UUID companyId) {
        if (status != JobStatus.PUBLISHED && !mayViewUnpublished(user, companyId)) {
            throw new ApiException(HttpStatus.NOT_FOUND, "Offre introuvable");
        }
    }

    /** EXT-SAVED-01: which of the offers the candidate bookmarked; null for other roles (no {@code saved} flag). */
    private Set<UUID> savedJobIds(AuthenticatedUser user, List<JobResponse> jobs) {
        if (!"CANDIDATE".equals(user.role())) {
            return null;
        }
        return savedJobs.savedAmong(user.id(), jobs.stream().map(JobResponse::getId).toList());
    }

    private boolean mayViewUnpublished(AuthenticatedUser user, UUID companyId) {
        return switch (user.role()) {
            case "ADMIN" -> true;
            case "RECRUITER" -> recruiterCompanies.companyIdOf(user.id()).filter(companyId::equals).isPresent();
            default -> false;
        };
    }

    /** {@code companyId=me} only makes sense for a recruiter; empty if they have no company yet. */
    private Optional<UUID> ownCompanyId(AuthenticatedUser user) {
        if (AuthenticatedUser.orVisitor(null).equals(user)) {
            throw new ApiException(HttpStatus.UNAUTHORIZED, "Authentification requise");
        }
        if (!"RECRUITER".equals(user.role())) {
            throw new ApiException(HttpStatus.FORBIDDEN, "companyId=me est réservé aux recruteurs");
        }
        return recruiterCompanies.companyIdOf(user.id());
    }

    private Specification<Job> visibility(AuthenticatedUser user, JobSearchCriteria criteria) {
        Specification<Job> visible = Specification.unrestricted();
        boolean admin = "ADMIN".equals(user.role());
        if (admin && criteria.status() != null) {
            visible = visible.and(JobSpecifications.hasStatus(criteria.status()));
        } else if (!admin) {
            visible = visible.and(JobSpecifications.hasStatus(JobStatus.PUBLISHED));
        }
        if (criteria.companyId() != null && !criteria.companyId().isBlank()) {
            visible = visible.and(JobSpecifications.ownedBy(parseCompanyId(criteria.companyId())));
        }
        return visible;
    }

    private Specification<Job> filters(JobSearchCriteria criteria) {
        Specification<Job> spec = Specification.unrestricted();
        if (criteria.location() != null && !criteria.location().isBlank()) {
            spec = spec.and(JobSpecifications.locatedIn(criteria.location()));
        }
        List<String> skills = cleaned(criteria.skills());
        if (!skills.isEmpty()) {
            spec = spec.and(JobSpecifications.requiresAnyOf(skills));
        }
        if (criteria.contractType() != null) {
            spec = spec.and(JobSpecifications.hasContractType(criteria.contractType()));
        }
        if (criteria.experienceLevel() != null) {
            spec = spec.and(JobSpecifications.hasExperienceLevel(criteria.experienceLevel()));
        }
        if (criteria.workMode() != null) {
            spec = spec.and(JobSpecifications.hasWorkMode(criteria.workMode()));
        }
        if (criteria.minSalary() != null) {
            spec = spec.and(JobSpecifications.paysAtLeast(criteria.minSalary()));
        }
        if (isGiven(criteria.language())) {
            spec = spec.and(JobSpecifications.requiresLanguage(criteria.language()));
        }
        if (isGiven(criteria.category())) {
            spec = spec.and(JobSpecifications.inCategory(criteria.category()));
        }
        if (isGiven(criteria.tag())) {
            spec = spec.and(JobSpecifications.isTagged(criteria.tag()));
        }
        if (isGiven(criteria.benefit())) {
            spec = spec.and(JobSpecifications.offersBenefit(criteria.benefit(), companiesOffering(criteria.benefit())));
        }
        return spec;
    }

    private static boolean isGiven(String text) {
        return text != null && !text.isBlank();
    }

    private static List<String> cleaned(List<String> skills) {
        return skills == null ? List.of()
                : skills.stream().filter(Objects::nonNull).map(String::strip).filter(s -> !s.isEmpty()).toList();
    }

    private static UUID parseCompanyId(String companyId) {
        try {
            return UUID.fromString(companyId.strip());
        } catch (IllegalArgumentException e) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "companyId doit être un identifiant d'entreprise valide");
        }
    }

    /** BE-JOB-23: without user-service, only the offers listing the benefit themselves are found. */
    private Set<UUID> companiesOffering(String benefit) {
        try {
            return companyClient.offeringBenefit(benefit.strip());
        } catch (RestClientException e) {
            log.warn("user-service indisponible, filtre par avantage limité aux avantages propres des offres : {}", e.getMessage());
            return Set.of();
        }
    }

    /** Company names are a nice-to-have: without user-service the page is still returned. */
    private Map<UUID, String> companyNames(List<JobResponse> jobs) {
        Set<UUID> companyIds = jobs.stream().map(JobResponse::getCompanyId).filter(Objects::nonNull).collect(Collectors.toSet());
        try {
            return companyClient.namesOf(companyIds);
        } catch (RestClientException e) {
            log.warn("user-service indisponible, offres renvoyées sans nom d'entreprise : {}", e.getMessage());
            return Map.of();
        }
    }

    /** Application counts are a nice-to-have: without application-service every offer shows 0. */
    private Map<UUID, Long> applicationCounts(List<JobResponse> jobs) {
        try {
            return countsClient.countsOf(jobs.stream().map(JobResponse::getId).toList());
        } catch (RestClientException e) {
            log.warn("application-service indisponible, nombre de candidatures mis à 0 : {}", e.getMessage());
            return Map.of();
        }
    }
}
