package com.smartrecruit.application.mail;

import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * Transactional emails (BE-NOTIF-02), bound from {@code mail-delivery.*}. The SMTP server itself is
 * configured by Spring Boot's {@code spring.mail.*} keys ({@code SMTP_HOST}, {@code SMTP_PORT}...).
 *
 * @param enabled         {@code false}: nothing is sent, the email is written to the logs (dev without SMTP)
 * @param from            sender, e.g. {@code SmartRecruit <no-reply@smartrecruit.local>}
 * @param frontendBaseUrl public URL of the SPA, used to build the links put in the emails
 */
@ConfigurationProperties(prefix = "mail-delivery")
public record MailDeliveryProperties(boolean enabled, String from, String frontendBaseUrl) {

    public MailDeliveryProperties {
        from = from == null || from.isBlank() ? "SmartRecruit <no-reply@smartrecruit.local>" : from;
        frontendBaseUrl = frontendBaseUrl == null || frontendBaseUrl.isBlank()
                ? "http://localhost:5173" : frontendBaseUrl.replaceAll("/+$", "");
    }

    /** Absolute link to a page of the SPA, {@code path} starting with {@code /}. */
    public String link(String path) {
        return frontendBaseUrl + path;
    }
}
