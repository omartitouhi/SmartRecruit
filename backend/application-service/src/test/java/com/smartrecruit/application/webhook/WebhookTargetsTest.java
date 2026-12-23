package com.smartrecruit.application.webhook;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

import static org.assertj.core.api.Assertions.assertThat;

/** BE-API-02: literal addresses only, no name is resolved. */
class WebhookTargetsTest {

    private final WebhookTargets targets = new WebhookTargets();

    @ParameterizedTest
    @ValueSource(strings = {"http://93.184.216.34/", "https://127.0.0.1/", "https://10.0.0.5/", "https://192.168.1.1/",
            "https://169.254.169.254/latest", "https://100.64.0.1/", "https://[::1]/", "https://[fd00::1]/",
            "https://user:pw@93.184.216.34/", "file:///etc/passwd", "pas une adresse"})
    void refusesInternalOrPlainAddresses(String url) {
        assertThat(targets.isAllowed(url)).isFalse();
    }

    @Test
    void acceptsAPublicHttpsAddress() {
        assertThat(targets.isAllowed("https://93.184.216.34/hook")).isTrue();
    }

    @Test
    void signsTheTimestampAndTheBody() {
        assertThat(WebhookSender.sign("s", "1", "{}")).hasSize(64).isNotEqualTo(WebhookSender.sign("s", "2", "{}"));
    }
}
