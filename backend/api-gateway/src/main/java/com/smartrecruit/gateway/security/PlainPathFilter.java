package com.smartrecruit.gateway.security;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;

/**
 * Refuses percent-encoded characters and {@code ;} parameters in the path. The other filters compare the raw URI
 * while the router matches decoded segments, so {@code /%61pi/v1/ai/...} would reach a service unchecked.
 * No route needs them: path variables are UUIDs, slugs and provider names.
 */
@Component
@Order(Ordered.HIGHEST_PRECEDENCE)
public class PlainPathFilter extends OncePerRequestFilter {

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        String uri = request.getRequestURI();
        if (uri.indexOf('%') >= 0 || uri.indexOf(';') >= 0) {
            GatewayErrorWriter.write(response, request, HttpStatus.BAD_REQUEST, "Chemin de requête invalide");
            return;
        }
        chain.doFilter(request, response);
    }
}
