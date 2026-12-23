package com.smartrecruit.user.ai;

import com.smartrecruit.user.dto.Labels;
import com.smartrecruit.user.gdpr.GdprErasureProperties;
import com.smartrecruit.user.security.InternalIdentityVerifier;
import com.smartrecruit.user.tracing.TraceFilter;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.MediaType;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;

import java.net.http.HttpClient;
import java.time.Duration;
import java.util.List;

/**
 * Skills catalogue of ai-service (BE-COMP-16): « nodejs » and « Node » become « Node.js », so that the stack of
 * a company compares with the skills of candidates and offers.
 */
@Slf4j
@Component
public class SkillCatalogueClient {

    private record Skills(List<String> skills) {
    }

    private final RestClient aiService;
    private final InternalIdentityVerifier signer;

    public SkillCatalogueClient(GdprErasureProperties properties, InternalIdentityVerifier signer) {
        HttpClient httpClient = HttpClient.newBuilder().version(HttpClient.Version.HTTP_1_1)
                .connectTimeout(Duration.ofSeconds(2)).build();
        JdkClientHttpRequestFactory requestFactory = new JdkClientHttpRequestFactory(httpClient);
        requestFactory.setReadTimeout(Duration.ofSeconds(3));
        this.aiService = TraceFilter.restClient().baseUrl(properties.aiServiceUri()).requestFactory(requestFactory).build();
        this.signer = signer;
    }

    /** Canonical names without duplicates; the names as they were typed when ai-service does not answer. */
    public List<String> canonical(List<String> names) {
        if (names.isEmpty()) {
            return names;
        }
        try {
            Skills answer = aiService.post().uri("/api/v1/ai/skills/normalize")
                    .headers(signer::addServiceIdentity)
                    .contentType(MediaType.APPLICATION_JSON)
                    .body(new Skills(names))
                    .retrieve()
                    .body(Skills.class);
            return answer == null || answer.skills() == null || answer.skills().isEmpty() ? names : Labels.clean(answer.skills());
        } catch (RuntimeException e) {
            log.warn("Catalogue de compétences indisponible, technologies enregistrées telles quelles ({})",
                    e.getClass().getSimpleName());
            return names;
        }
    }
}
