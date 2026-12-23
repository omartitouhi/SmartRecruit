package com.smartrecruit.auth.service;

import org.junit.jupiter.api.Test;

import java.util.Arrays;
import java.util.Base64;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** BE-AUTH-09: encryption at rest of the TOTP secrets. */
class SecretCipherTest {

    private static String key(int length, int fill) {
        byte[] raw = new byte[length];
        Arrays.fill(raw, (byte) fill);
        return Base64.getEncoder().encodeToString(raw);
    }

    private final SecretCipher cipher = new SecretCipher(key(32, 1));

    @Test
    void readsBackWhatItEncryptedAndNeverGivesTheSameTextTwice() {
        String first = cipher.encrypt("GEZDGNBV");

        assertThat(cipher.decrypt(first)).isEqualTo("GEZDGNBV");
        assertThat(cipher.encrypt("GEZDGNBV")).isNotEqualTo(first);
    }

    @Test
    void refusesAnAlteredTextAndAnotherKey() {
        String stored = cipher.encrypt("GEZDGNBV");
        byte[] altered = Base64.getDecoder().decode(stored);
        altered[altered.length - 1] ^= 1;

        assertThatThrownBy(() -> cipher.decrypt(Base64.getEncoder().encodeToString(altered))).isInstanceOf(IllegalStateException.class);
        assertThatThrownBy(() -> new SecretCipher(key(32, 2)).decrypt(stored)).isInstanceOf(IllegalStateException.class);
    }

    @Test
    void refusesAKeyOfTheWrongLengthAtStartup() {
        assertThatThrownBy(() -> new SecretCipher(key(16, 1)))
                .isInstanceOf(IllegalStateException.class).hasMessageContaining("32 octets").hasMessageContaining("16");
    }
}
