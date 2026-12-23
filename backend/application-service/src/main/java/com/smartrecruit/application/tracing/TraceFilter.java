package com.smartrecruit.application.tracing;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.slf4j.MDC;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.core.task.TaskDecorator;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * BE-OPS-16: the {@code traceId} of every log line. It comes from the W3C {@code traceparent} header set by the
 * api-gateway and goes on with the calls to the other services and with the {@code @Async} tasks.
 */
@Component
@Order(Ordered.HIGHEST_PRECEDENCE)
public class TraceFilter extends OncePerRequestFilter implements TaskDecorator {

    static final String HEADER = "traceparent";
    static final String TRACE_ID = "traceId";
    private static final Pattern TRACEPARENT = Pattern.compile("00-([0-9a-f]{32})-[0-9a-f]{16}-[0-9a-f]{2}");

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        String header = request.getHeader(HEADER);
        Matcher matcher = TRACEPARENT.matcher(header == null ? "" : header);
        MDC.put(TRACE_ID, matcher.matches() ? matcher.group(1) : newId());
        try {
            chain.doFilter(request, response);
        } finally {
            MDC.remove(TRACE_ID);
        }
    }

    /** Builder of the clients that call our own services; never for an external one. */
    public static RestClient.Builder restClient() {
        return RestClient.builder().requestInterceptor((request, body, execution) -> {
            String traceId = MDC.get(TRACE_ID);
            if (traceId != null) {
                request.getHeaders().set(HEADER, "00-" + traceId + "-" + newId().substring(16) + "-01");
            }
            return execution.execute(request, body);
        });
    }

    @Override
    public Runnable decorate(Runnable task) {
        return carry(task);
    }

    /** The task, with the trace of the thread that submits it. */
    public static Runnable carry(Runnable task) {
        String traceId = MDC.get(TRACE_ID);
        if (traceId == null) {
            return task;
        }
        return () -> {
            MDC.put(TRACE_ID, traceId);
            try {
                task.run();
            } finally {
                MDC.remove(TRACE_ID);
            }
        };
    }

    private static String newId() {
        return UUID.randomUUID().toString().replace("-", "");
    }
}
