package com.smartrecruit.job.client;

import com.smartrecruit.job.model.CodeLanguage;
import com.smartrecruit.job.tracing.TraceFilter;
import org.springframework.core.ParameterizedTypeReference;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;

import java.net.http.HttpClient;
import java.time.Duration;
import java.util.List;

/**
 * {@code POST /run} of code-runner (BE-CODE-01). No signed identity on purpose: that service runs the code of strangers,
 * so it must hold nothing worth stealing.
 */
@Component
public class CodeRunnerClient {

    public enum Status {
        OK, ERROR, TIMEOUT, MEMORY_LIMIT, OUTPUT_LIMIT
    }

    public record Result(Status status, String stdout, String stderr, int durationMs) {
    }

    private record Request(CodeLanguage language, String code, List<String> inputs) {
    }

    private final RestClient client;

    public CodeRunnerClient(ServiceEndpointsProperties endpoints) {
        HttpClient http = HttpClient.newBuilder().version(HttpClient.Version.HTTP_1_1).connectTimeout(Duration.ofSeconds(3)).build();
        JdkClientHttpRequestFactory requestFactory = new JdkClientHttpRequestFactory(http);
        // Twenty cases that all reach the time limit, a few at a time.
        requestFactory.setReadTimeout(Duration.ofSeconds(110));
        this.client = TraceFilter.restClient().baseUrl(endpoints.codeRunnerUri()).requestFactory(requestFactory).build();
    }

    /**
     * Runs the program once per input, each run on its own.
     *
     * @throws RestClientException if code-runner fails, is overloaded or is unreachable
     */
    public List<Result> run(CodeLanguage language, String code, List<String> inputs) {
        List<Result> results = client.post().uri("/run").body(new Request(language, code, inputs)).retrieve()
                .body(new ParameterizedTypeReference<>() {
                });
        if (results == null || results.size() != inputs.size()) {
            throw new RestClientException("code-runner: incomplete answer");
        }
        return results;
    }
}
