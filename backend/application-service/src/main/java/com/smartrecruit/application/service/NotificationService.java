package com.smartrecruit.application.service;

import com.smartrecruit.application.dto.NotificationPage;
import com.smartrecruit.application.dto.NotificationResponse;
import com.smartrecruit.application.exception.ApiException;
import com.smartrecruit.application.model.Notification;
import com.smartrecruit.application.push.NotificationCreated;
import com.smartrecruit.application.repository.NotificationRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.util.UUID;

/** BE-NOTIF-01. */
@Service
@RequiredArgsConstructor
@Slf4j
public class NotificationService {

    private static final int MAX_PAGE_SIZE = 100;

    private final NotificationRepository notifications;
    private final ApplicationEventPublisher events;
    private final Clock clock;

    /** Best effort, like the audit: a notification that cannot be stored never fails the business action. */
    public void notify(UUID userId, String type, String message, String link) {
        try {
            notifications.save(Notification.builder().id(UUID.randomUUID()).userId(userId).type(type)
                    .message(message).link(link).read(false).createdAt(clock.instant()).build());
            events.publishEvent(new NotificationCreated(userId, message, link));
        } catch (RuntimeException e) {
            log.warn("Notification {} for {} not stored: {}", type, userId, e.getMessage());
        }
    }

    @Transactional(readOnly = true)
    public NotificationPage list(UUID userId, boolean unreadOnly, int page, int size) {
        PageRequest paging = PageRequest.of(Math.max(page, 0), Math.min(Math.max(size, 1), MAX_PAGE_SIZE));
        Page<Notification> result = unreadOnly
                ? notifications.findByUserIdAndReadFalseOrderByCreatedAtDesc(userId, paging)
                : notifications.findByUserIdOrderByCreatedAtDesc(userId, paging);
        return new NotificationPage(result.getContent().stream().map(NotificationResponse::from).toList(),
                notifications.countByUserIdAndReadFalse(userId), result.getTotalElements(), paging.getPageNumber(),
                paging.getPageSize());
    }

    /** 404 for someone else's notification, so ids of other users are not revealed. */
    @Transactional
    public NotificationResponse markRead(UUID userId, UUID id) {
        Notification notification = notifications.findByIdAndUserId(id, userId)
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "Notification introuvable"));
        notification.setRead(true);
        return NotificationResponse.from(notifications.save(notification));
    }

    @Transactional
    public int markAllRead(UUID userId) {
        return notifications.markAllRead(userId);
    }
}
