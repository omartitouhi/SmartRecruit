package com.smartrecruit.application.room;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.DefaultValue;

import java.time.Duration;
import java.util.List;

/**
 * Video room of the interviews (BE-INT-05).
 *
 * @param openBefore     how long before the interview the room opens
 * @param closeAfter     how long after its planned end the room closes
 * @param stunUrls       servers telling a browser its public address; empty = same network only
 * @param turnUrls       relays (coturn) for the networks that block direct connections; empty = none
 * @param turnSecret     {@code static-auth-secret} of coturn, signs the short-lived credentials
 * @param turnCredentialTtl validity of these credentials
 */
@ConfigurationProperties(prefix = "interview-room")
public record InterviewRoomProperties(@DefaultValue("15m") Duration openBefore, @DefaultValue("1h") Duration closeAfter,
                                      @DefaultValue List<String> stunUrls, @DefaultValue List<String> turnUrls,
                                      String turnSecret, @DefaultValue("12h") Duration turnCredentialTtl) {
}
