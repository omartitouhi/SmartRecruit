package com.smartrecruit.job.site;

import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * Public pages of the offers (BE-JOB-25), bound from {@code site.*}.
 *
 * @param publicUrl      public URL of the frontend, base of every address given to search engines and job boards
 * @param defaultCountry ISO code of the country of an offer whose location names none
 */
@ConfigurationProperties(prefix = "site")
public record SiteProperties(String publicUrl, String defaultCountry) {

    public SiteProperties {
        publicUrl = publicUrl == null || publicUrl.isBlank() ? "http://localhost:5173" : publicUrl.replaceAll("/+$", "");
        defaultCountry = defaultCountry == null || defaultCountry.isBlank() ? "TN" : defaultCountry;
    }

    /** @param path starts with {@code /} */
    public String link(String path) {
        return publicUrl + path;
    }
}
