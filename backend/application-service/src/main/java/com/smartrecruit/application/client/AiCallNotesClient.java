package com.smartrecruit.application.client;

import com.smartrecruit.application.exception.ApiException;
import com.smartrecruit.application.security.InternalIdentityVerifier;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Component;
import org.springframework.web.client.HttpClientErrorException;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Optional;

/** {@code /api/v1/ai/interview/live/**} of ai-service (AI-INT-06). It keeps nothing, and is not told who is speaking. */
@Slf4j
@Component
public class AiCallNotesClient {

    private static final Duration STATUS_TTL = Duration.ofMinutes(1);

    private record Installed(boolean speech) {
    }

    private record Availability(boolean speech, Instant readAt) {
    }

    private record Transcript(String text) {
    }

    public record Criterion(String key, String label) {
    }

    /** @param speaker {@code CANDIDATE} or {@code COMPANY} */
    public record Passage(String speaker, String text) {
    }

    private record DraftRequest(String jobTitle, List<Criterion> criteria, List<Passage> passages) {
    }

    /** @param passage rank in the passages that were sent */
    public record Quote(String text, int passage) {
    }

    public record Point(String question, String summary, Quote quote) {
    }

    public record Evidence(String key, String label, List<Quote> evidence) {
    }

    public record Draft(List<Point> points, List<Evidence> criteria, List<Quote> asked, int leftOut, String engine) {
    }

    private final RestClient client;
    private final RestClient speechClient;
    private final RestClient slowClient;
    private final Clock clock;
    private volatile Availability availability;

    public AiCallNotesClient(ServiceEndpointsProperties endpoints, InternalIdentityVerifier signer, Clock clock) {
        this.clock = clock;
        this.client = ServiceRestClients.create(endpoints.aiServiceUri(), signer, clock, Duration.ofSeconds(3));
        this.speechClient = ServiceRestClients.create(endpoints.aiServiceUri(), signer, clock, Duration.ofSeconds(70));
        // One call of the model for each answer; ai-service stops calling it after ten minutes.
        this.slowClient = ServiceRestClients.create(endpoints.aiServiceUri(), signer, clock, Duration.ofMinutes(13));
    }

    /** Whether the transcription is installed; false when ai-service does not reply. */
    public boolean available() {
        Availability known = availability;
        Instant now = clock.instant();
        if (known == null || known.readAt().plus(STATUS_TTL).isBefore(now)) {
            known = new Availability(readStatus(), now);
            availability = known;
        }
        return known.speech();
    }

    private boolean readStatus() {
        try {
            Installed installed = client.get().uri("/api/v1/ai/interview/live/status").retrieve().body(Installed.class);
            return installed != null && installed.speech();
        } catch (RestClientException e) {
            log.warn("État de la transcription inconnu : {}", e.getMessage());
            return false;
        }
    }

    /** Empty when nobody speaks in it. 400 for anything but a readable WAV, 503 when the transcription does not reply. */
    public String transcribe(byte[] wav) {
        try {
            Transcript transcript = speechClient.post().uri("/api/v1/ai/interview/live/transcribe")
                    .contentType(MediaType.APPLICATION_OCTET_STREAM).body(wav).retrieve().body(Transcript.class);
            return transcript == null || transcript.text() == null ? "" : transcript.text();
        } catch (HttpClientErrorException e) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "Enregistrement illisible");
        } catch (RestClientException e) {
            log.warn("Transcription indisponible : {}", e.getMessage());
            throw new ApiException(HttpStatus.SERVICE_UNAVAILABLE, "La transcription ne répond pas");
        }
    }

    /** Empty when ai-service does not reply. */
    public Optional<Draft> draft(String jobTitle, List<Criterion> criteria, List<Passage> passages) {
        try {
            return Optional.ofNullable(slowClient.post().uri("/api/v1/ai/interview/live/draft")
                    .body(new DraftRequest(jobTitle, criteria, passages)).retrieve().body(Draft.class));
        } catch (RestClientException e) {
            log.warn("Brouillon des notes d'entretien indisponible : {}", e.getMessage());
            return Optional.empty();
        }
    }
}
