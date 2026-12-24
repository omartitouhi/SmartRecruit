package com.smartrecruit.gateway.tracing;

import jakarta.servlet.http.HttpServletRequest;
import org.junit.jupiter.api.Test;
import org.slf4j.MDC;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

import java.util.Collections;

import static org.assertj.core.api.Assertions.assertThat;

/** BE-OPS-16: each request gets its own trace, whatever the client sends. */
class TraceFilterTest {

    private static final String FORGED = "00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01";

    @Test
    void replacesTheTraceOfTheClient() throws Exception {
        MockHttpServletRequest request = new MockHttpServletRequest();
        request.addHeader("Traceparent", FORGED);
        request.addHeader("Accept", "text/html");

        new TraceFilter().doFilter(request, new MockHttpServletResponse(), (forwarded, response) -> {
            HttpServletRequest seen = (HttpServletRequest) forwarded;
            String traceparent = seen.getHeader("TraceParent");
            assertThat(traceparent).matches("00-(?!0{32})[0-9a-f]{32}-[0-9a-f]{16}-0[13]").contains(MDC.get("traceId")).isNotEqualTo(FORGED);
            assertThat(Collections.list(seen.getHeaders("traceparent"))).containsExactly(traceparent);
            assertThat(Collections.list(seen.getHeaderNames())).containsExactlyInAnyOrder("Accept", "traceparent");
            assertThat(seen.getHeader("Accept")).isEqualTo("text/html");
            assertThat(Collections.list(seen.getHeaders("Accept"))).containsExactly("text/html");
        });

        assertThat(MDC.get("traceId")).isNull();
    }
}
