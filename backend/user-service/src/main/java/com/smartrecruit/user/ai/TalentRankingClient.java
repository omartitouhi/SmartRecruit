package com.smartrecruit.user.ai;

import com.smartrecruit.user.gdpr.GdprErasureProperties;
import com.smartrecruit.user.security.InternalIdentityVerifier;
import com.smartrecruit.user.tracing.TraceFilter;
import org.springframework.http.MediaType;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;

import java.net.http.HttpClient;
import java.time.Duration;
import java.util.Collection;
import java.util.List;
import java.util.UUID;

/** Free-text search over the analysed CVs (AI-SEARCH-01): {@code POST /api/v1/ai/talent-search/rank} of ai-service. */
@Component
public class TalentRankingClient {

    public record Ranked(UUID candidateId, double score, String reason) {
    }

    private record Request(String query, Collection<UUID> candidateIds) {
    }

    private record Answer(List<Ranked> results) {
    }

    private final RestClient aiService;
    private final InternalIdentityVerifier signer;

    public TalentRankingClient(GdprErasureProperties properties, InternalIdentityVerifier signer) {
        HttpClient httpClient = HttpClient.newBuilder().version(HttpClient.Version.HTTP_1_1).connectTimeout(Duration.ofSeconds(2)).build();
        JdkClientHttpRequestFactory requestFactory = new JdkClientHttpRequestFactory(httpClient);
        requestFactory.setReadTimeout(Duration.ofSeconds(45)); // the first search after many new CVs reads them all
        this.aiService = TraceFilter.restClient().baseUrl(properties.aiServiceUri()).requestFactory(requestFactory).build();
        this.signer = signer;
    }

    /**
     * Those of {@code candidateIds} whose CV is close to {@code query}, the closest first, at most 100.
     *
     * @throws org.springframework.web.client.RestClientException if ai-service fails or is unreachable
     */
    public List<Ranked> rank(String query, Collection<UUID> candidateIds) {
        if (candidateIds.isEmpty()) {
            return List.of();
        }
        Answer answer = aiService.post().uri("/api/v1/ai/talent-search/rank")
                .headers(signer::addServiceIdentity)
                .contentType(MediaType.APPLICATION_JSON)
                .body(new Request(query, candidateIds))
                .retrieve().body(Answer.class);
        return answer == null || answer.results() == null ? List.of() : answer.results();
    }
}
