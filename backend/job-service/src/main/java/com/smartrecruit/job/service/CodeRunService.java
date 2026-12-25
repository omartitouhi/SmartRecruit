package com.smartrecruit.job.service;

import com.smartrecruit.job.client.CodeRunnerClient;
import com.smartrecruit.job.client.CodeRunnerClient.Result;
import com.smartrecruit.job.client.CodeRunnerClient.Status;
import com.smartrecruit.job.dto.CodeDtos.RunOutcome;
import com.smartrecruit.job.exception.ApiException;
import com.smartrecruit.job.model.CodeLanguage;
import com.smartrecruit.job.model.CodingExercise.Case;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.client.RestClientException;

import java.util.List;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.stream.IntStream;

/** Runs asked for by someone in front of their editor (BE-CODE-02), one at a time per person. */
@Slf4j
@Service
@RequiredArgsConstructor
public class CodeRunService {

    private final CodeRunnerClient runner;

    private final Set<UUID> running = ConcurrentHashMap.newKeySet();

    public List<RunOutcome> free(UUID userId, CodeLanguage language, String code, List<String> inputs) {
        return run(userId, language, code, inputs).stream().map(result -> outcome(result, null)).toList();
    }

    public List<RunOutcome> compared(UUID userId, CodeLanguage language, String code, List<Case> cases) {
        // No visible example: the program still runs once, to show its errors.
        if (cases.isEmpty()) {
            return free(userId, language, code, List.of(""));
        }
        List<Result> results = run(userId, language, code, cases.stream().map(Case::input).toList());
        return IntStream.range(0, results.size()).mapToObj(i -> outcome(results.get(i),
                results.get(i).status() == Status.OK && cases.get(i).accepts(results.get(i).stdout()))).toList();
    }

    private static RunOutcome outcome(Result result, Boolean passed) {
        return new RunOutcome(result.status(), result.stdout(), result.stderr(), result.durationMs(), passed);
    }

    private List<Result> run(UUID userId, CodeLanguage language, String code, List<String> inputs) {
        if (!running.add(userId)) {
            throw new ApiException(HttpStatus.TOO_MANY_REQUESTS, "Attendez la fin de l'exécution en cours");
        }
        try {
            return runner.run(language, code, inputs);
        } catch (RestClientException e) {
            log.warn("code-runner unavailable: {}", e.getMessage());
            throw new ApiException(HttpStatus.SERVICE_UNAVAILABLE, "L'exécution du code est momentanément indisponible. Réessayez dans un instant.");
        } finally {
            running.remove(userId);
        }
    }
}
