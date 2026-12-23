package com.smartrecruit.auth.controller;

import com.smartrecruit.auth.security.AuthenticatedUser;
import com.smartrecruit.auth.security.RawText;
import com.smartrecruit.auth.service.JwtService;
import com.smartrecruit.auth.service.SessionService;
import com.smartrecruit.auth.service.TwoFactorService;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.UUID;

/** Two-factor authentication (BE-AUTH-09) and sessions (BE-AUTH-10) of the caller. */
@RestController
@RequestMapping("/api/v1/auth")
@RequiredArgsConstructor
public class SecurityController {

    public record CodeRequest(@NotBlank(message = "Le code est obligatoire") @Size(max = 20) String code) {
    }

    public record PasswordRequest(@NotBlank(message = "Le mot de passe est obligatoire") @RawText String password) {
    }

    private final TwoFactorService twoFactor;
    private final SessionService sessions;
    private final JwtService jwt;

    @GetMapping("/2fa")
    public TwoFactorService.Status status(@AuthenticationPrincipal AuthenticatedUser user) {
        return twoFactor.status(user.id());
    }

    @PostMapping("/2fa/setup")
    public TwoFactorService.Setup setup(@AuthenticationPrincipal AuthenticatedUser user) {
        return twoFactor.setup(user.id());
    }

    @PostMapping("/2fa/enable")
    public TwoFactorService.BackupCodes enable(@AuthenticationPrincipal AuthenticatedUser user, @Valid @RequestBody CodeRequest request) {
        return twoFactor.enable(user.id(), request.code());
    }

    @PostMapping("/2fa/disable")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void disable(@AuthenticationPrincipal AuthenticatedUser user, @Valid @RequestBody PasswordRequest request) {
        twoFactor.disable(user.id(), request.password());
    }

    @GetMapping("/sessions")
    public List<SessionService.Session> sessions(@AuthenticationPrincipal AuthenticatedUser user,
                                                 @RequestHeader("Authorization") String authorization) {
        return sessions.list(user.id(), jwt.sessionOf(authorization));
    }

    @DeleteMapping("/sessions/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void revoke(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id) {
        sessions.revoke(user.id(), id);
    }

    /** Every session but the current one. */
    @DeleteMapping("/sessions")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void revokeOthers(@AuthenticationPrincipal AuthenticatedUser user, @RequestHeader("Authorization") String authorization) {
        sessions.revokeOthers(user.id(), jwt.sessionOf(authorization));
    }
}
