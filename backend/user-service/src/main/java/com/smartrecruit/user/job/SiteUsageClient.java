package com.smartrecruit.user.job;

import com.smartrecruit.user.exception.ApiException;
import com.smartrecruit.user.gdpr.GdprErasureProperties;
import com.smartrecruit.user.security.InternalIdentityVerifier;
import com.smartrecruit.user.tracing.TraceFilter;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.HttpStatus;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;

import java.net.http.HttpClient;
import java.time.Duration;
import java.util.UUID;

/** Asks job-service how many published offers refer to a site (BE-COMP-13). */
@Slf4j
@Component
public class SiteUsageClient {

    private record SiteUsage(long publishedOffers) {
    }

    private final RestClient jobService;
    private final InternalIdentityVerifier signer;

    public SiteUsageClient(GdprErasureProperties properties, InternalIdentityVerifier signer) {
        HttpClient httpClient = HttpClient.newBuilder().version(HttpClient.Version.HTTP_1_1)
                .connectTimeout(Duration.ofSeconds(3)).build();
        JdkClientHttpRequestFactory requestFactory = new JdkClientHttpRequestFactory(httpClient);
        requestFactory.setReadTimeout(Duration.ofSeconds(5));
        this.jobService = TraceFilter.restClient().baseUrl(properties.jobServiceUri()).requestFactory(requestFactory).build();
        this.signer = signer;
    }

    /** @throws ApiException 503 when job-service does not answer: nothing says the site is free */
    public long publishedOffersAt(UUID siteId) {
        SiteUsage usage;
        try {
            usage = jobService.get().uri("/internal/v1/jobs/site-usage?siteId={id}", siteId)
                    .headers(signer::addServiceIdentity)
                    .retrieve()
                    .body(SiteUsage.class);
        } catch (RuntimeException e) {
            log.warn("Utilisation du site {} inconnue : job-service indisponible ({})", siteId, e.getClass().getSimpleName());
            usage = null;
        }
        if (usage == null) {
            throw new ApiException(HttpStatus.SERVICE_UNAVAILABLE,
                    "Impossible de vérifier les offres de ce site pour le moment. Réessayez dans un instant.");
        }
        return usage.publishedOffers();
    }
}
