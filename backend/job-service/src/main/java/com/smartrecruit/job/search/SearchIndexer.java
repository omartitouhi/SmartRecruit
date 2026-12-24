package com.smartrecruit.job.search;

import com.smartrecruit.job.model.Job;
import com.smartrecruit.job.model.JobStatus;
import com.smartrecruit.job.repository.JobRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.scheduling.annotation.Async;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.event.TransactionalEventListener;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.client.RestClientException;

import java.time.Clock;
import java.time.Instant;
import java.util.Collection;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;

/**
 * BE-OPS-15: keeps {@link SearchIndex} in step with the published offers: each change right after its commit, then a
 * regular comparison that fills a new index and catches up on what an OpenSearch outage made it miss.
 */
@Slf4j
@Component
@RequiredArgsConstructor
public class SearchIndexer {

    private static final int BATCH = 200;

    private final SearchIndex index;
    private final JobRepository jobs;
    private final TransactionTemplate transaction;
    private final Clock clock;

    @Async
    @TransactionalEventListener
    public void changed(JobChanged event) {
        if (index.isEnabled()) {
            attempt(() -> update(List.of(event.jobId())));
        }
    }

    /** Runs only while scheduling is enabled ({@code JobExpiryScheduler}, off in tests which call it directly). */
    @Scheduled(initialDelayString = "${search.initial-delay:10s}", fixedDelayString = "${search.sync-interval:1m}")
    public void synchronize() {
        if (!index.isEnabled()) {
            return;
        }
        attempt(() -> {
            Map<UUID, Long> indexed = index.content();
            Map<UUID, Long> published = new HashMap<>();
            jobs.findVersions(JobStatus.PUBLISHED).forEach(job -> published.put(job.getId(), SearchIndex.version(job.getUpdatedAt())));
            Set<UUID> different = new HashSet<>(indexed.keySet());
            different.addAll(published.keySet());
            different.removeIf(id -> published.containsKey(id) && published.get(id).equals(indexed.get(id)));
            List<UUID> ids = List.copyOf(different);
            for (int from = 0; from < ids.size(); from += BATCH) {
                update(ids.subList(from, Math.min(from + BATCH, ids.size())));
            }
            if (!ids.isEmpty()) {
                log.info("Index de recherche : {} offre(s) remise(s) à jour", ids.size());
            }
        });
    }

    private void update(Collection<UUID> ids) {
        Instant readAt = clock.instant();
        transaction.executeWithoutResult(status -> {
            List<Job> published = jobs.findAllById(ids).stream().filter(job -> job.getStatus() == JobStatus.PUBLISHED).toList();
            Set<UUID> removed = new HashSet<>(ids);
            removed.removeAll(published.stream().map(Job::getId).collect(Collectors.toSet()));
            index.write(published, removed, readAt);
        });
    }

    private static void attempt(Runnable action) {
        try {
            action.run();
        } catch (RestClientException e) {
            log.warn("Index de recherche non mis à jour, rattrapé à la prochaine comparaison : {}", e.getMessage());
        }
    }
}
