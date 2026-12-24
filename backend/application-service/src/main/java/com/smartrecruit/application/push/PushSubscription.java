package com.smartrecruit.application.push;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Index;
import jakarta.persistence.Table;
import lombok.AllArgsConstructor;
import lombok.Getter;
import lombok.NoArgsConstructor;

import java.time.Instant;
import java.util.UUID;

/** A browser that receives the notifications of an account (BE-NOTIF-03). The endpoint identifies the browser. */
@Entity
@Table(name = "push_subscriptions", indexes = @Index(name = "idx_push_subscriptions_user", columnList = "userId"))
@Getter
@NoArgsConstructor
@AllArgsConstructor
public class PushSubscription {

    @Id
    @Column(length = 1000)
    private String endpoint;

    @Column(nullable = false)
    private UUID userId;

    /** Public key of the browser, base64url. */
    @Column(nullable = false)
    private String p256dh;

    /** Secret shared with the browser, base64url. */
    @Column(nullable = false)
    private String auth;

    @Column(nullable = false)
    private Instant createdAt;
}
