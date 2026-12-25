package com.smartrecruit.application.client;

import com.smartrecruit.application.aiinterview.AiInterview.Note;
import com.smartrecruit.application.security.InternalIdentityVerifier;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;

import java.time.Clock;
import java.time.Duration;
import java.util.List;
import java.util.Optional;

/** {@code POST /api/v1/ai/interview/first/**} of ai-service (AI-INT-05). It keeps nothing, and is told neither who the candidate is nor their CV. */
@Slf4j
@Component
public class AiInterviewClient {

    public record Turn(String question, String answer, boolean followUp) {
    }

    /** @param turns the question of the company, then its follow-ups */
    public record Topic(String criterion, List<Turn> turns) {
    }

    private record FollowUpRequest(String jobTitle, List<Turn> turns, List<String> otherQuestions) {
    }

    private record FollowUp(String question) {
    }

    private record NotesRequest(String jobTitle, List<Topic> topics) {
    }

    public record Notes(List<Note> criteria, String engine) {
    }

    private final RestClient client;
    /** Notes are prepared in the background, one call of the model for each question. */
    private final RestClient slowClient;

    public AiInterviewClient(ServiceEndpointsProperties endpoints, InternalIdentityVerifier signer, Clock clock) {
        this.client = ServiceRestClients.create(endpoints.aiServiceUri(), signer, clock, Duration.ofSeconds(25));
        this.slowClient = ServiceRestClients.create(endpoints.aiServiceUri(), signer, clock, Duration.ofMinutes(8));
    }

    /** Empty when the answer is enough, or when ai-service does not reply: the interview goes on with the next question. */
    public Optional<String> followUp(String jobTitle, List<Turn> turns, List<String> otherQuestions) {
        try {
            return Optional.ofNullable(client.post().uri("/api/v1/ai/interview/first/follow-up")
                    .body(new FollowUpRequest(jobTitle, turns, otherQuestions)).retrieve().body(FollowUp.class)).map(FollowUp::question);
        } catch (RestClientException e) {
            log.warn("Relance d'entretien indisponible : {}", e.getMessage());
            return Optional.empty();
        }
    }

    /** Empty when ai-service does not reply. */
    public Optional<Notes> notes(String jobTitle, List<Topic> topics) {
        try {
            return Optional.ofNullable(slowClient.post().uri("/api/v1/ai/interview/first/notes")
                    .body(new NotesRequest(jobTitle, topics)).retrieve().body(Notes.class));
        } catch (RestClientException e) {
            log.warn("Notes d'entretien indisponibles : {}", e.getMessage());
            return Optional.empty();
        }
    }
}
