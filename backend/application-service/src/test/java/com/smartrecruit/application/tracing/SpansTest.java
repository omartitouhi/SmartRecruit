package com.smartrecruit.application.tracing;

import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.web.servlet.HandlerMapping;

import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;

/** BE-OPS-16: what leaves for Jaeger. */
class SpansTest {

    @Test
    void aRequestIsSentWithItsRouteAndNeverItsAddress() throws Exception {
        CompletableFuture<String> received = new CompletableFuture<>();
        HttpServer jaeger = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        jaeger.createContext("/v1/traces", exchange -> {
            received.complete(new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.ISO_8859_1));
            exchange.sendResponseHeaders(200, -1);
            exchange.close();
        });
        jaeger.start();
        try {
            Spans spans = new Spans("http://127.0.0.1:" + jaeger.getAddress().getPort() + "/v1/traces", 1.0, "essai-service");
            MockHttpServletRequest request = new MockHttpServletRequest("GET", "/invitations/jeton-secret");
            MockHttpServletRequest probe = new MockHttpServletRequest("GET", "/actuator/health");
            MockHttpServletResponse failed = new MockHttpServletResponse();
            failed.setStatus(503);
            new TraceFilter().doFilter(probe, new MockHttpServletResponse(), (req, res) -> { });
            new TraceFilter().doFilter(request, failed,
                    (req, res) -> req.setAttribute(HandlerMapping.BEST_MATCHING_PATTERN_ATTRIBUTE, "/invitations/{token}"));
            spans.close(); // sends what is waiting

            assertThat(received.get(10, TimeUnit.SECONDS)).contains("GET /invitations/{token}", "essai-service")
                    .doesNotContain("jeton-secret", "actuator");
        } finally {
            jaeger.stop(0);
        }
    }
}
