package com.smartrecruit.gateway.config;

import com.smartrecruit.gateway.security.GatewayErrorWriter;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.client.ResourceAccessException;

import java.io.IOException;

/** A service that is stopped or still starting answers 503 in the shared error format, not a bare 500. */
@RestControllerAdvice
public class UnreachableServiceHandler {

    private static final Logger log = LoggerFactory.getLogger(UnreachableServiceHandler.class);

    @ExceptionHandler(ResourceAccessException.class)
    void unreachable(ResourceAccessException e, HttpServletRequest request, HttpServletResponse response) throws IOException {
        log.warn("Service injoignable pour {} {} : {}", request.getMethod(), request.getRequestURI(), e.getMessage());
        if (!response.isCommitted()) {
            GatewayErrorWriter.write(response, request, HttpStatus.SERVICE_UNAVAILABLE,
                    "Service momentanément indisponible, réessayez dans un instant");
        }
    }
}
