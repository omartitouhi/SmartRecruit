package com.smartrecruit.application.dto;

import java.util.List;

/** One page of a user's notifications plus their total unread count (for the bell badge). */
public record NotificationPage(List<NotificationResponse> content, long unreadCount, long totalElements, int page, int size) {
}
