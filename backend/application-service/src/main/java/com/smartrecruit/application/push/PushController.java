package com.smartrecruit.application.push;

import com.smartrecruit.application.security.AuthenticatedUser;
import com.smartrecruit.application.security.RawText;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/**
 * BE-NOTIF-03, whatever the role. Nothing to call to stop: the browser cancels its subscription, the push service then
 * answers 410 and the subscription is deleted.
 */
@RestController
@RequestMapping("/api/v1/notifications/push")
@RequiredArgsConstructor
public class PushController {

    /** {@code publicKey}: null when push is not configured. */
    public record PushKey(String publicKey) {
    }

    public record SubscriptionRequest(
            @RawText @NotBlank(message = "L'adresse est obligatoire") @Size(max = 1000, message = "Adresse trop longue") String endpoint,
            @NotBlank(message = "La clé est obligatoire") @Size(max = 200, message = "Clé trop longue") String p256dh,
            @NotBlank(message = "Le secret est obligatoire") @Size(max = 100, message = "Secret trop long") String auth) {
    }

    private final PushService push;

    @GetMapping
    public PushKey key() {
        return new PushKey(push.publicKey());
    }

    @PostMapping
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void subscribe(@AuthenticationPrincipal AuthenticatedUser user, @Valid @RequestBody SubscriptionRequest request) {
        push.subscribe(user.id(), request.endpoint(), request.p256dh(), request.auth());
    }
}
