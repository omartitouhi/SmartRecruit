package com.smartrecruit.application.push;

import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * Web Push (BE-NOTIF-03), bound from {@code push.*}. Without keys the service runs and nothing is pushed.
 *
 * @param publicKey  VAPID public key: uncompressed P-256 point, base64url, given to the browsers
 * @param privateKey VAPID private key: 32 bytes, base64url
 * @param subject    contact of the sender for the push services, {@code mailto:} or {@code https:}
 */
@ConfigurationProperties(prefix = "push")
public record PushProperties(String publicKey, String privateKey, String subject) {

    public boolean configured() {
        return publicKey != null && !publicKey.isBlank() && privateKey != null && !privateKey.isBlank();
    }
}
