package com.smartrecruit.auth.service;

import org.junit.jupiter.api.Test;

import java.time.Instant;

import static org.assertj.core.api.Assertions.assertThat;

/** BE-AUTH-09, with the vectors of RFC 6238 appendix B (last six digits). */
class TotpTest {

    /** "12345678901234567890" in base32. */
    private static final String SECRET = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";

    @Test
    void followsTheRfcVectors() {
        assertThat(Totp.code(SECRET, 59 / 30)).isEqualTo("287082");
        assertThat(Totp.code(SECRET, 1111111109L / 30)).isEqualTo("081804");
        assertThat(Totp.code(SECRET, 20000000000L / 30)).isEqualTo("353130");
    }

    @Test
    void acceptsACodeOnceAndOnlyAroundItsTime() {
        Instant at = Instant.ofEpochSecond(1111111109L);
        long step = Totp.matchingStep(SECRET, "081804", at, null);
        assertThat(step).isEqualTo(1111111109L / 30);
        assertThat(Totp.matchingStep(SECRET, "081804", at.plusSeconds(30), null)).isEqualTo(step);
        assertThat(Totp.matchingStep(SECRET, "081804", at, step)).isEqualTo(-1);
        assertThat(Totp.matchingStep(SECRET, "081804", at.plusSeconds(120), null)).isEqualTo(-1);
    }

    @Test
    void shortensAddresses() {
        assertThat(Device.shorten("41.226.12.7")).isEqualTo("41.226.12.x");
        assertThat(Device.shorten("2001:db8:1:2::7")).isEqualTo("2001:db8:1:…");
        assertThat(Device.shorten("<script>")).isNull();
    }
}
