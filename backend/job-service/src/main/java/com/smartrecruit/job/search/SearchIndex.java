package com.smartrecruit.job.search;

import com.smartrecruit.job.model.Job;
import com.smartrecruit.job.model.JobSkill;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.io.ClassPathResource;
import org.springframework.http.MediaType;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.client.HttpClientErrorException;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Collection;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.stream.Stream;
import java.util.zip.CRC32;

/**
 * BE-OPS-15: text of the published offers in OpenSearch, which finds them despite typos, accents and synonyms. It only
 * answers with ids: what may be seen and every other filter stay with the database, so a late index never shows a closed
 * offer. The settings, synonyms included, are in {@code search/jobs-index.json}.
 */
@Slf4j
@Component
public class SearchIndex {

    static final int MAX_RESULTS = 1000;
    // shortcut: one request lists the whole index; page through it (search_after) beyond 10 000 published offers.
    static final int MAX_OFFERS = 10_000;
    private static final Duration PAUSE = Duration.ofSeconds(30);

    private final RestClient client;
    private final ObjectMapper json;
    private final Clock clock;
    private final String settings;
    private final String index;
    private volatile Instant pausedUntil = Instant.MIN;

    public SearchIndex(ObjectMapper json, Clock clock, @Value("${search.url:}") String url,
                       @Value("${search.username:}") String username, @Value("${search.password:}") String password) {
        this.json = json;
        this.clock = clock;
        this.settings = read("search/jobs-index.json");
        this.index = "jobs-" + checksum(settings);
        SimpleClientHttpRequestFactory http = new SimpleClientHttpRequestFactory();
        http.setConnectTimeout(Duration.ofSeconds(1));
        http.setReadTimeout(Duration.ofSeconds(3));
        this.client = url.isBlank() ? null : RestClient.builder().baseUrl(url).requestFactory(http)
                .defaultHeaders(headers -> {
                    if (!username.isBlank()) {
                        headers.setBasicAuth(username, password, StandardCharsets.UTF_8);
                    }
                }).build();
    }

    public boolean isEnabled() {
        return client != null;
    }

    /**
     * Published offers matching the text, best first; empty when OpenSearch cannot tell: search the database then. After a
     * failure it is left alone for 30 s, so that an outage does not slow every search down.
     */
    public Optional<List<UUID>> matching(String text) {
        if (!isEnabled() || clock.instant().isBefore(pausedUntil)) {
            return Optional.empty();
        }
        try {
            JsonNode found = client.post().uri("/{index}/_search", index).contentType(MediaType.APPLICATION_JSON)
                    .body(query(text)).retrieve().body(JsonNode.class);
            return Optional.of(found.path("hits").path("hits").valueStream()
                    .map(hit -> UUID.fromString(hit.path("_id").asString())).toList());
        } catch (RestClientException e) {
            pausedUntil = clock.instant().plus(PAUSE);
            log.warn("OpenSearch indisponible, recherche dans la base : {}", e.getMessage());
            return Optional.empty();
        }
    }

    /** Offers of the index with their last change (epoch milliseconds); creates the index if needed. */
    Map<UUID, Long> content() {
        JsonNode found;
        try {
            client.post().uri("/{index}/_refresh", index).retrieve().toBodilessEntity();
            found = client.post().uri("/{index}/_search", index).contentType(MediaType.APPLICATION_JSON)
                    .body(Map.of("size", MAX_OFFERS, "_source", List.of("updatedAt"), "query", Map.of("match_all", Map.of())))
                    .retrieve().body(JsonNode.class);
        } catch (HttpClientErrorException.NotFound e) {
            create();
            return Map.of();
        }
        Map<UUID, Long> content = new HashMap<>();
        found.path("hits").path("hits").forEach(hit ->
                content.put(UUID.fromString(hit.path("_id").asString()), hit.path("_source").path("updatedAt").asLong()));
        return content;
    }

    /**
     * Writes and removes offers. The versions make the order of arrival irrelevant: an older state never replaces a newer one.
     *
     * @param readAt when the database was read, the version of the removals
     */
    void write(Collection<Job> offers, Collection<UUID> removed, Instant readAt) {
        if (offers.isEmpty() && removed.isEmpty()) {
            return;
        }
        StringBuilder lines = new StringBuilder();
        for (Job job : offers) {
            lines.append(line(Map.of("index", target(job.getId(), version(job.getUpdatedAt())))));
            Map<String, Object> document = new HashMap<>();
            document.put("title", job.getTitle());
            document.put("description", job.getDescription());
            document.put("skills", Stream.concat(job.getRequiredSkills().stream().map(JobSkill::getName), job.getTags().stream()).toList());
            document.put("updatedAt", version(job.getUpdatedAt()));
            lines.append(line(document));
        }
        removed.forEach(id -> lines.append(line(Map.of("delete", target(id, readAt.toEpochMilli())))));
        JsonNode answer = client.post().uri("/{index}/_bulk?refresh=true", index).contentType(MediaType.parseMediaType("application/x-ndjson"))
                .body(lines.toString().getBytes(StandardCharsets.UTF_8)).retrieve().body(JsonNode.class);
        List<String> failures = new ArrayList<>();
        answer.path("items").forEach(item -> item.forEach(result -> {
            // 409: a newer state is already there; 404: nothing to remove
            if (result.has("error") && result.path("status").asInt() != 409) {
                failures.add(result.path("_id").asString() + " " + result.path("error").path("reason").asString());
            }
        }));
        if (!failures.isEmpty()) {
            log.warn("{} offre(s) refusée(s) par OpenSearch, la première : {}", failures.size(), failures.getFirst());
        }
    }

    static long version(Instant updatedAt) {
        return updatedAt == null ? 0 : updatedAt.toEpochMilli();
    }

    private Map<String, Object> target(UUID id, long version) {
        return Map.of("_id", id.toString(), "version", version, "version_type", "external_gte");
    }

    private String line(Object value) {
        return json.writeValueAsString(value) + "\n";
    }

    private void create() {
        try {
            client.put().uri("/{index}", index).contentType(MediaType.APPLICATION_JSON).body(settings).retrieve().toBodilessEntity();
            log.info("Index de recherche {} créé", index);
        } catch (HttpClientErrorException.BadRequest e) {
            if (!e.getResponseBodyAsString().contains("resource_already_exists_exception")) {
                throw e;
            }
            log.debug("Index {} déjà créé par un autre exemplaire", index);
        }
    }

    /** Every word is asked, exactly, misspelt, by synonym or by its beginning; the title counts most, then the skills. */
    private static Map<String, Object> query(String text) {
        return Map.of("size", MAX_RESULTS, "_source", false, "query", Map.of("bool", Map.of(
                "must", List.of(Map.of("bool", Map.of("should", List.of(
                        misspelt("all", text, 1),
                        words("match", "all", text, 1),
                        Map.of("match_bool_prefix", Map.of("all", Map.of("query", text, "operator", "and", "analyzer", PLAIN))))))),
                "should", List.of(
                        misspelt("title", text, 4),
                        words("match", "title", text, 4),
                        Map.of("match_phrase", Map.of("title", Map.of("query", text, "boost", 4, "analyzer", PLAIN))),
                        misspelt("skills", text, 2)))));
    }

    /** Analyzer without the synonyms, which cannot be combined with typos. */
    private static final String PLAIN = "job_plain_query";

    private static Map<String, Object> words(String type, String field, String text, int boost) {
        return Map.of(type, Map.of(field, Map.of("query", text, "operator", "and", "boost", boost)));
    }

    private static Map<String, Object> misspelt(String field, String text, int boost) {
        return Map.of("match", Map.of(field, Map.of("query", text, "operator", "and", "fuzziness", "AUTO", "prefix_length", 1,
                "analyzer", PLAIN, "boost", boost)));
    }

    /** A change of settings gives a new index, filled by {@link SearchIndexer}; the replicas not yet updated keep the old one. */
    private static String checksum(String settings) {
        CRC32 crc = new CRC32();
        crc.update(settings.getBytes(StandardCharsets.UTF_8));
        return Long.toHexString(crc.getValue());
    }

    private static String read(String resource) {
        try {
            return new ClassPathResource(resource).getContentAsString(StandardCharsets.UTF_8);
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }
}
