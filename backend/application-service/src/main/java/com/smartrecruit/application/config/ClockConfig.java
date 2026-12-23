package com.smartrecruit.application.config;

import com.smartrecruit.application.calendar.CalendarProperties;
import com.smartrecruit.application.calendar.TokenCipher;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

import java.time.Clock;

@Configuration
public class ClockConfig {

    /** Injected wherever "now" matters so tests can control time. */
    @Bean
    public Clock clock() {
        return Clock.systemUTC();
    }

    /** Encrypts the webhook secrets (BE-API-02) with the key of the calendar tokens. */
    @Bean
    public TokenCipher tokenCipher(CalendarProperties calendar) {
        return new TokenCipher(calendar.tokenEncryptionKey());
    }
}
