package com.smartrecruit.gateway.features;

import com.smartrecruit.gateway.security.GatewayErrorWriter;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;
import tools.jackson.databind.ObjectMapper;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.Map;

/**
 * Feature flags (BE-OPS-18): serves {@code GET /api/v1/flags} to the frontend and refuses requests for a disabled
 * feature before authentication, so a switched-off feature costs nothing downstream.
 */
@Component
@Order(Ordered.HIGHEST_PRECEDENCE + 5)
public class FeatureFlagFilter extends OncePerRequestFilter {

    static final String FLAGS_PATH = "/api/v1/flags";

    private final FeatureFlags flags;
    private final FeatureFlagProperties properties;
    private final ObjectMapper mapper = new ObjectMapper();

    public FeatureFlagFilter(FeatureFlags flags, FeatureFlagProperties properties) {
        this.flags = flags;
        this.properties = properties;
    }

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        return !request.getRequestURI().startsWith("/api/");
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        String uri = request.getRequestURI();
        if (FLAGS_PATH.equals(uri) && "GET".equals(request.getMethod())) {
            response.setContentType(MediaType.APPLICATION_JSON_VALUE);
            response.setCharacterEncoding(StandardCharsets.UTF_8.name());
            response.getWriter().write(mapper.writeValueAsString(Map.of("flags", flags.all())));
            return;
        }
        for (Map.Entry<String, java.util.List<String>> guarded : properties.paths().entrySet()) {
            if (!flags.enabled(guarded.getKey()) && guarded.getValue().stream().anyMatch(prefix -> matches(uri, prefix))) {
                GatewayErrorWriter.write(response, request, HttpStatus.NOT_FOUND,
                        "Fonctionnalité désactivée : " + guarded.getKey());
                return;
            }
        }
        chain.doFilter(request, response);
    }

    /** Whole path segments only: {@code /api/v1/ai/matching} must not guard {@code /api/v1/ai/matching-other}. */
    private static boolean matches(String uri, String prefix) {
        return uri.equals(prefix) || uri.startsWith(prefix + "/");
    }
}
