package com.smartrecruit.job.site;

import com.smartrecruit.job.client.CompanyDirectoryClient;
import com.smartrecruit.job.client.CompanyDirectoryClient.CompanySummary;
import com.smartrecruit.job.dto.JobResponse;
import com.smartrecruit.job.model.Job;
import com.smartrecruit.job.model.JobStatus;
import com.smartrecruit.job.repository.JobRepository;
import com.smartrecruit.job.repository.JobSpecifications;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Slice;
import org.springframework.data.domain.Sort;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.client.RestClientException;

import java.util.Collection;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.function.Consumer;
import java.util.function.Function;
import java.util.stream.Collectors;

/** Reads the offers online, with their company. */
@Slf4j
@Component
@RequiredArgsConstructor
class PublishedOffers {

    /** Also the most companies user-service gives at once. */
    private static final int BATCH = 100;
    private static final Sort ORDER = Sort.by(Sort.Order.desc("publishedAt"), Sort.Order.asc("id"));

    private final JobRepository jobs;
    private final CompanyDirectoryClient companies;
    private final TransactionTemplate transaction;

    Optional<PublishedOffer> find(UUID id) {
        JobResponse job = transaction.execute(status -> jobs.findById(id)
                .filter(found -> found.getStatus() == JobStatus.PUBLISHED).map(JobResponse::from).orElse(null));
        return Optional.ofNullable(job).map(found -> withCompany(List.of(found)).getFirst());
    }

    /** Newest first, a hundred at a time. @param companyId null for every company */
    void forEach(UUID companyId, Consumer<PublishedOffer> action) {
        Specification<Job> online = JobSpecifications.hasStatus(JobStatus.PUBLISHED);
        Specification<Job> filter = companyId == null ? online : online.and(JobSpecifications.ownedBy(companyId));
        PageRequest page = PageRequest.of(0, BATCH, ORDER);
        Slice<JobResponse> batch;
        do {
            PageRequest current = page;
            batch = transaction.execute(status -> jobs.findAll(filter, current).map(JobResponse::from));
            withCompany(batch.getContent()).forEach(action);
            page = page.next();
        } while (batch.hasNext());
    }

    private List<PublishedOffer> withCompany(List<JobResponse> batch) {
        Map<UUID, CompanySummary> byId = companiesOf(batch.stream().map(JobResponse::getCompanyId).collect(Collectors.toSet()));
        return batch.stream().map(job -> new PublishedOffer(job, byId.get(job.getCompanyId()))).toList();
    }

    Map<UUID, CompanySummary> companiesOf(Collection<UUID> ids) {
        try {
            return companies.summariesOf(ids).stream().collect(Collectors.toMap(CompanySummary::id, Function.identity(), (a, b) -> a));
        } catch (RestClientException e) {
            log.warn("Entreprises indisponibles pour les pages publiques : {}", e.getMessage());
            return Map.of();
        }
    }
}
