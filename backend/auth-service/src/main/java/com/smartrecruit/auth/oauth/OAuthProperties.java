package com.smartrecruit.auth.oauth;

import org.springframework.boot.context.properties.ConfigurationProperties;

import java.util.Map;

/**
 * OpenID Connect providers by name ({@code google}, {@code linkedin}).
 *
 * @param redirectBaseUrl the provider comes back to {@code <redirectBaseUrl>/oauth/callback/<provider>}, a page of the SPA
 */
@ConfigurationProperties(prefix = "auth.oauth")
public record OAuthProperties(String redirectBaseUrl, Map<String, Provider> providers) {

    public OAuthProperties {
        redirectBaseUrl = redirectBaseUrl == null ? "http://localhost:5173" : redirectBaseUrl;
        providers = providers == null ? Map.of() : providers;
    }

    public record Provider(String clientId, String clientSecret, String authorizationUri, String tokenUri, String userinfoUri) {

        boolean isConfigured() {
            return clientId != null && !clientId.isBlank() && clientSecret != null && !clientSecret.isBlank();
        }
    }
}
