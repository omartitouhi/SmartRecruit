package com.smartrecruit.application.calendar;

import com.smartrecruit.application.exception.ApiException;
import com.smartrecruit.application.model.InterviewMode;
import org.junit.jupiter.api.Test;

import java.util.Base64;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** BE-INT-04 — token encryption, provider lookup, id_token parsing and PKCE. */
class CalendarUnitTest {

    private static final String KEY = Base64.getEncoder().encodeToString(new byte[32]);

    @Test
    void tokensRoundTripAndAreNotStoredInClear() {
        TokenCipher cipher = new TokenCipher(KEY);
        String stored = cipher.encrypt("ya29.secret");
        assertThat(stored).doesNotContain("ya29");
        assertThat(cipher.encrypt("ya29.secret")).isNotEqualTo(stored);
        assertThat(cipher.decrypt(stored)).isEqualTo("ya29.secret");
        assertThat(cipher.encrypt(null)).isNull();
        assertThat(cipher.decrypt(null)).isNull();
    }

    @Test
    void tamperedOrForeignTokensAreRejected() {
        TokenCipher cipher = new TokenCipher(KEY);
        byte[] raw = Base64.getDecoder().decode(cipher.encrypt("token"));
        raw[raw.length - 1] ^= 1;
        assertThatThrownBy(() -> cipher.decrypt(Base64.getEncoder().encodeToString(raw))).isInstanceOf(IllegalStateException.class);
        assertThatThrownBy(() -> cipher.decrypt("AQID")).isInstanceOf(IllegalStateException.class);
        assertThatThrownBy(() -> cipher.decrypt("not base64!")).isInstanceOf(IllegalStateException.class);
        String other = new TokenCipher(Base64.getEncoder().encodeToString("x".repeat(32).getBytes())).encrypt("token");
        assertThatThrownBy(() -> cipher.decrypt(other)).isInstanceOf(IllegalStateException.class);
    }

    @Test
    void keyMustBe32Base64Bytes() {
        assertThatThrownBy(() -> new TokenCipher("short")).isInstanceOf(IllegalStateException.class);
        assertThatThrownBy(() -> new TokenCipher("***")).isInstanceOf(IllegalStateException.class);
        assertThatThrownBy(() -> new TokenCipher(null)).isInstanceOf(IllegalStateException.class);
    }

    @Test
    void providersAreFoundBySlug() {
        assertThat(CalendarProvider.fromSlug("GOOGLE")).isEqualTo(CalendarProvider.GOOGLE);
        assertThat(CalendarProvider.fromSlug("outlook").label()).isEqualTo("Outlook");
        assertThatThrownBy(() -> CalendarProvider.fromSlug("yahoo")).isInstanceOf(ApiException.class);
    }

    @Test
    void propertiesDefaultToUnconfiguredProviders() {
        CalendarProperties properties = new CalendarProperties("http://spa.test/", KEY, null, null);
        assertThat(properties.of(CalendarProvider.GOOGLE).configured()).isFalse();
        assertThat(properties.of(CalendarProvider.OUTLOOK).configured()).isFalse();
        assertThat(properties.redirectUri(CalendarProvider.OUTLOOK)).isEqualTo("http://spa.test/recruiter/calendar/callback/outlook");
        assertThat(new CalendarProperties(" ", KEY, null, null).redirectBaseUrl()).isEqualTo("http://localhost:5173");
        assertThat(new CalendarProperties(null, "", null, null).tokenEncryptionKey()).isEqualTo(CalendarProperties.DEV_TOKEN_KEY);
        assertThat(new CalendarProperties.Provider("id", " ", "a", "t", null, "api").configured()).isFalse();
    }

    @Test
    void emailIsReadFromTheIdTokenWhenPresent() {
        assertThat(CalendarApiClient.emailFrom(CalendarTestSupport.idToken("{\"email\":\"a@b.test\"}"))).isEqualTo("a@b.test");
        assertThat(CalendarApiClient.emailFrom(CalendarTestSupport.idToken("{\"sub\":\"1\"}"))).isNull();
        assertThat(CalendarApiClient.emailFrom(null)).isNull();
        assertThat(CalendarApiClient.emailFrom("nodot")).isNull();
        assertThat(CalendarApiClient.emailFrom("a.!!!.c")).isNull();
        assertThat(CalendarApiClient.emailFrom("a." + Base64.getUrlEncoder().encodeToString("not json".getBytes()) + ".c")).isNull();
    }

    @Test
    void pkceChallengeIsTheRfc7636Example() {
        assertThat(CalendarConnectionService.challenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"))
                .isEqualTo("E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
    }

    @Test
    void modeLabels() {
        assertThat(InterviewCalendarSync.modeLabel(null)).isEqualTo("modalité à préciser");
        assertThat(InterviewCalendarSync.modeLabel(InterviewMode.ON_SITE)).isEqualTo("sur site");
    }
}
