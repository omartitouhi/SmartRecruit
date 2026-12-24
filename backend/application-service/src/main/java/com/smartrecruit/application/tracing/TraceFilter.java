package com.smartrecruit.application.tracing;

import io.opentelemetry.api.trace.Span;
import io.opentelemetry.api.trace.SpanKind;
import io.opentelemetry.api.trace.StatusCode;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.slf4j.MDC;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.core.task.TaskDecorator;
import org.springframework.http.client.ClientHttpResponse;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;
import org.springframework.web.filter.OncePerRequestFilter;
import org.springframework.web.servlet.HandlerMapping;

import java.io.IOException;

/**
 * BE-OPS-16: the {@code traceId} of every log line. It comes from the W3C {@code traceparent} header set by the
 * api-gateway and goes on with the calls to the other services and with the {@code @Async} tasks.
 */
@Component
@Order(Ordered.HIGHEST_PRECEDENCE)
public class TraceFilter extends OncePerRequestFilter implements TaskDecorator {

    /** Probes and metrics, called every few seconds. */
    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        return request.getRequestURI().startsWith("/actuator");
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        Span span = Spans.start(request.getMethod(), SpanKind.SERVER, request.getHeader(Spans.HEADER));
        Spans.Current current = Spans.enter(span);
        try {
            chain.doFilter(request, response);
        } finally {
            Object route = request.getAttribute(HandlerMapping.BEST_MATCHING_PATTERN_ATTRIBUTE);
            if (route != null) {
                span.updateName(request.getMethod() + " " + route);
            }
            span.setAttribute("http.response.status_code", response.getStatus());
            if (response.getStatus() >= 500) {
                span.setStatus(StatusCode.ERROR);
            }
            current.close();
        }
    }

    /** Builder of the clients that call our own services; never for an external one. */
    public static RestClient.Builder restClient() {
        return RestClient.builder().requestInterceptor((request, body, execution) -> {
            String traceparent = MDC.get(Spans.HEADER);
            if (traceparent == null) {
                return execution.execute(request, body);
            }
            Span span = Spans.start(request.getMethod() + " " + request.getURI().getHost(), SpanKind.CLIENT, traceparent);
            request.getHeaders().set(Spans.HEADER, Spans.header(span));
            try {
                ClientHttpResponse response = execution.execute(request, body);
                span.setAttribute("http.response.status_code", response.getStatusCode().value());
                return response;
            } catch (IOException e) {
                span.setStatus(StatusCode.ERROR, e.getClass().getSimpleName());
                throw e;
            } finally {
                span.end();
            }
        });
    }

    @Override
    public Runnable decorate(Runnable task) {
        return carry(task);
    }

    /** The task, with the trace of the thread that submits it. */
    public static Runnable carry(Runnable task) {
        String traceparent = MDC.get(Spans.HEADER);
        if (traceparent == null) {
            return task;
        }
        return () -> {
            try (Spans.Current current = Spans.enter(Spans.start("background task", SpanKind.INTERNAL, traceparent))) {
                task.run();
            }
        };
    }
}
