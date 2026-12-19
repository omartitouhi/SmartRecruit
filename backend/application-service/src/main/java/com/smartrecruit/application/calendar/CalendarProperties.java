package com.smartrecruit.application.calendar;

import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * Calendar synchronisation (BE-INT-04), bound from {@code calendar.*}. A provider without client id and secret is
 * reported as unavailable: the service runs without any credentials.
 *
 * @param redirectBaseUrl    public URL of the SPA; the provider redirects to {@code <base>/recruiter/calendar/callback/<provider>}
 * @param tokenEncryptionKey AES-256 key (32 bytes, base64) encrypting the stored OAuth tokens; blank = development key
 */
@ConfigurationProperties(prefix = "calendar")
public record CalendarProperties(String redirectBaseUrl, String tokenEncryptionKey, Provider google, Provider outlook) {

    /** OAuth2 client and endpoints of one provider; {@code revokeUri} may be blank (no revocation endpoint). */
    public record Provider(String clientId, String clientSecret, String authorizationUri, String tokenUri,
                           String revokeUri, String apiBaseUri) {

        static final Provider NONE = new Provider(null, null, null, null, null, null);

        public boolean configured() {
            return notBlank(clientId) && notBlank(clientSecret) && notBlank(authorizationUri) && notBlank(tokenUri)
                    && notBlank(apiBaseUri);
        }
    }

    /** Development-only key, used when none is set (also when the variable is passed empty by docker compose). */
    static final String DEV_TOKEN_KEY = "c21hcnRyZWNydWl0LWRldi1vbmx5LWNhbC1rZXktMzI=";

    public CalendarProperties {
        tokenEncryptionKey = notBlank(tokenEncryptionKey) ? tokenEncryptionKey : DEV_TOKEN_KEY;
        redirectBaseUrl = notBlank(redirectBaseUrl) ? redirectBaseUrl.replaceAll("/+$", "") : "http://localhost:5173";
        google = google == null ? Provider.NONE : google;
        outlook = outlook == null ? Provider.NONE : outlook;
    }

    public Provider of(CalendarProvider provider) {
        return provider == CalendarProvider.GOOGLE ? google : outlook;
    }

    /** Redirect URI registered with the provider: a page of the SPA, which hands the code back to the API. */
    public String redirectUri(CalendarProvider provider) {
        return redirectBaseUrl + "/recruiter/calendar/callback/" + provider.slug();
    }

    private static boolean notBlank(String value) {
        return value != null && !value.isBlank();
    }
}
