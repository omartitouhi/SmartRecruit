package com.smartrecruit.application.tracing;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.slf4j.MDC;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.web.client.MockRestServiceServer;
import org.springframework.web.client.ResourceAccessException;
import org.springframework.web.client.RestClient;

import java.io.IOException;
import java.util.concurrent.atomic.AtomicReference;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.hamcrest.Matchers.matchesPattern;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.header;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.headerDoesNotExist;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.requestTo;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withException;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withSuccess;

/** BE-OPS-16: the trace received, written in the logs and passed on. */
class TraceFilterTest {

    private static final String ID = "4bf92f3577b34da6a3ce929d0e0e4736";

    private final TraceFilter filter = new TraceFilter();

    @AfterEach
    void clear() {
        MDC.clear();
    }

    private String traceOf(String traceparent) throws Exception {
        MockHttpServletRequest request = new MockHttpServletRequest();
        if (traceparent != null) {
            request.addHeader("traceparent", traceparent);
        }
        AtomicReference<String> seen = new AtomicReference<>();
        filter.doFilter(request, new MockHttpServletResponse(), (req, res) -> seen.set(MDC.get("traceId")));
        assertThat(MDC.get("traceId")).isNull();
        return seen.get();
    }

    @Test
    void keepsTheTraceReceivedAndReplacesAnUnreadableOne() throws Exception {
        assertThat(traceOf("00-" + ID + "-00f067aa0ba902b7-01")).isEqualTo(ID);
        assertThat(traceOf(null)).matches("(?!0{32})[0-9a-f]{32}");
        assertThat(traceOf("00-x\nforged line-1-01")).matches("(?!0{32})[0-9a-f]{32}");
    }

    @Test
    void passesTheTraceOnToTheOtherServices() {
        RestClient.Builder builder = TraceFilter.restClient();
        MockRestServiceServer server = MockRestServiceServer.bindTo(builder).build();
        server.expect(requestTo("/a")).andExpect(headerDoesNotExist("traceparent")).andRespond(withSuccess());
        server.expect(requestTo("/b")).andExpect(header("traceparent", matchesPattern("00-" + ID + "-[0-9a-f]{16}-0[13]")))
                .andRespond(withSuccess());
        server.expect(requestTo("/c")).andRespond(withException(new IOException("coupure")));
        RestClient client = builder.build();

        client.get().uri("/a").retrieve().toBodilessEntity();
        MDC.put("traceparent", "00-" + ID + "-00f067aa0ba902b7-01");
        client.get().uri("/b").retrieve().toBodilessEntity();
        assertThatThrownBy(() -> client.get().uri("/c").retrieve().toBodilessEntity()).isInstanceOf(ResourceAccessException.class);

        server.verify();
    }

    @Test
    void aBackgroundTaskKeepsTheTraceOfTheRequest() {
        AtomicReference<String> seen = new AtomicReference<>();
        Runnable task = () -> seen.set(MDC.get("traceId"));
        assertThat(filter.decorate(task)).isSameAs(task);

        MDC.put("traceparent", "00-" + ID + "-00f067aa0ba902b7-01");
        Runnable carried = filter.decorate(task);
        MDC.clear();
        carried.run();

        assertThat(seen.get()).isEqualTo(ID);
        assertThat(MDC.get("traceId")).isNull();
    }
}
