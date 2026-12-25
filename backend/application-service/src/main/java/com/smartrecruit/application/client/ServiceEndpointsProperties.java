package com.smartrecruit.application.client;

import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * Base URIs of the services application-service calls directly (not through the gateway).
 * {@code authServiceUri} (BE-NOTIF-02) defaults to the local auth-service.
 */
@ConfigurationProperties(prefix = "services")
public record ServiceEndpointsProperties(String jobServiceUri, String userServiceUri, String aiServiceUri,
                                         String dashboardServiceUri, String authServiceUri, String codeRunnerUri) {

    public ServiceEndpointsProperties {
        authServiceUri = authServiceUri == null || authServiceUri.isBlank() ? "http://localhost:8081" : authServiceUri;
    }
}
