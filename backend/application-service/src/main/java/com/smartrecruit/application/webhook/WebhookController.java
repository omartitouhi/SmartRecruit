package com.smartrecruit.application.webhook;

import com.smartrecruit.application.security.AuthenticatedUser;
import com.smartrecruit.application.security.RawText;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

/** BE-API-02: webhook of the caller's company, reserved to its owners. */
@RestController
@RequestMapping("/api/v1/webhooks")
@PreAuthorize("hasRole('RECRUITER')")
@RequiredArgsConstructor
public class WebhookController {

    public record WebhookRequest(@NotBlank(message = "L'adresse est obligatoire") @Size(max = 500) @RawText String url) {
    }

    private final WebhookService webhooks;

    @GetMapping("/me")
    public WebhookService.WebhookView get(@AuthenticationPrincipal AuthenticatedUser user) {
        return webhooks.get(user.id());
    }

    @PutMapping("/me")
    public WebhookService.WebhookView set(@AuthenticationPrincipal AuthenticatedUser user, @Valid @RequestBody WebhookRequest request) {
        return webhooks.set(user.id(), request.url().strip());
    }

    @DeleteMapping("/me")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void remove(@AuthenticationPrincipal AuthenticatedUser user) {
        webhooks.remove(user.id());
    }

    @GetMapping("/me/deliveries")
    public List<WebhookService.DeliveryView> deliveries(@AuthenticationPrincipal AuthenticatedUser user) {
        return webhooks.deliveries(user.id());
    }
}
