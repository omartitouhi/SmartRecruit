package com.smartrecruit.application.push;

import java.util.UUID;

/** An in-app notification was stored; {@code link} is a frontend path or null. */
public record NotificationCreated(UUID userId, String message, String link) {
}
