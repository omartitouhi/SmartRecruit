package com.smartrecruit.application.tracing;

import io.opentelemetry.api.common.AttributeKey;
import io.opentelemetry.api.trace.Span;
import io.opentelemetry.api.trace.SpanContext;
import io.opentelemetry.api.trace.SpanKind;
import io.opentelemetry.api.trace.TraceFlags;
import io.opentelemetry.api.trace.TraceState;
import io.opentelemetry.api.trace.Tracer;
import io.opentelemetry.context.Context;
import io.opentelemetry.exporter.otlp.http.trace.OtlpHttpSpanExporter;
import io.opentelemetry.sdk.resources.Resource;
import io.opentelemetry.sdk.trace.SdkTracerProvider;
import io.opentelemetry.sdk.trace.export.BatchSpanProcessor;
import io.opentelemetry.sdk.trace.export.SimpleSpanProcessor;
import io.opentelemetry.sdk.trace.export.SpanExporter;
import io.opentelemetry.sdk.trace.samplers.Sampler;
import jakarta.annotation.PreDestroy;
import org.slf4j.MDC;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * BE-OPS-16: the steps of a request, sent to Jaeger when {@code TRACING_OTLP_URL} is set. The current one is in the logging
 * context, where {@code traceId} is on every log line. Names are route patterns: no identifier, no token, no query.
 */
@Component
public class Spans {

    public static final String HEADER = "traceparent";
    public static final String TRACE_ID = "traceId";
    private static final Pattern TRACEPARENT = Pattern.compile("00-([0-9a-f]{32})-([0-9a-f]{16})-([0-9a-f]{2})");

    /** Static for the clients and listeners built outside Spring. */
    /** Without any processor, the SDK would give no identifier at all. */
    private static final Tracer IDENTIFIERS_ONLY = SdkTracerProvider.builder()
            .addSpanProcessor(SimpleSpanProcessor.create(SpanExporter.composite())).build().get("smartrecruit");
    private static volatile Tracer tracer = IDENTIFIERS_ONLY;

    private final SdkTracerProvider provider;

    public Spans(@Value("${tracing.otlp-url:}") String url, @Value("${tracing.sampling:1.0}") double sampling,
                 @Value("${spring.application.name:smartrecruit}") String service) {
        if (url.isBlank()) {
            provider = null;
            return;
        }
        provider = SdkTracerProvider.builder()
                .setResource(Resource.getDefault().merge(Resource.builder().put(AttributeKey.stringKey("service.name"), service).build()))
                .setSampler(Sampler.parentBased(Sampler.traceIdRatioBased(sampling)))
                .addSpanProcessor(BatchSpanProcessor.builder(OtlpHttpSpanExporter.builder().setEndpoint(url).build()).build())
                .build();
        tracer = provider.get("smartrecruit");
    }

    /** Next step of the trace of this W3C header; first step of a new trace when it is missing or unreadable. */
    public static Span start(String name, SpanKind kind, String traceparent) {
        Matcher matcher = TRACEPARENT.matcher(traceparent == null ? "" : traceparent);
        Context parent = !matcher.matches() ? Context.root() : Context.root().with(Span.wrap(SpanContext.createFromRemoteParent(
                matcher.group(1), matcher.group(2), TraceFlags.fromHex(matcher.group(3), 0), TraceState.getDefault())));
        return tracer.spanBuilder(name).setSpanKind(kind).setParent(parent).startSpan();
    }

    public static String header(Span span) {
        SpanContext context = span.getSpanContext();
        return "00-" + context.getTraceId() + "-" + context.getSpanId() + "-" + context.getTraceFlags().asHex();
    }

    /** Makes the span the current step of this thread until {@link Current#close()}, which also ends it. */
    public static Current enter(Span span) {
        MDC.put(TRACE_ID, span.getSpanContext().getTraceId());
        MDC.put(HEADER, header(span));
        return () -> {
            MDC.remove(TRACE_ID);
            MDC.remove(HEADER);
            span.end();
        };
    }

    public interface Current extends AutoCloseable {
        @Override
        void close();
    }

    @PreDestroy
    void close() {
        if (provider != null) {
            tracer = IDENTIFIERS_ONLY;
            provider.close();
        }
    }
}
