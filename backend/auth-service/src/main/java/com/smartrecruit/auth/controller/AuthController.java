package com.smartrecruit.auth.controller;

import com.smartrecruit.auth.dto.AccountResponse;
import com.smartrecruit.auth.dto.ForgotPasswordRequest;
import com.smartrecruit.auth.dto.LoginRequest;
import com.smartrecruit.auth.dto.RefreshTokenRequest;
import com.smartrecruit.auth.dto.RegisterRequest;
import com.smartrecruit.auth.dto.ResendVerificationRequest;
import com.smartrecruit.auth.dto.ResetPasswordRequest;
import com.smartrecruit.auth.dto.TokenResponse;
import com.smartrecruit.auth.dto.VerifyEmailRequest;
import com.smartrecruit.auth.exception.ApiException;
import com.smartrecruit.auth.security.AuthenticatedUser;
import com.smartrecruit.auth.model.Account;
import com.smartrecruit.auth.model.Role;
import com.smartrecruit.auth.service.AuthService;
import com.smartrecruit.auth.service.EmailVerificationService;
import com.smartrecruit.auth.service.PasswordResetService;
import com.smartrecruit.auth.service.PendingApplicationsClient;
import com.smartrecruit.auth.service.Device;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/auth")
@RequiredArgsConstructor
public class AuthController {

    private final AuthService authService;
    private final PasswordResetService passwordResetService;
    private final EmailVerificationService emailVerificationService;
    private final PendingApplicationsClient pendingApplications;

    @PostMapping("/register")
    @ResponseStatus(HttpStatus.CREATED)
    public AccountResponse register(@Valid @RequestBody RegisterRequest request) {
        return authService.register(request);
    }

    /** Account of the caller, identified by the access token. */
    @GetMapping("/me")
    public AccountResponse me(@AuthenticationPrincipal AuthenticatedUser user) {
        return authService.getAccount(user.id());
    }

    @PostMapping("/login")
    public TokenResponse login(@Valid @RequestBody LoginRequest request, HttpServletRequest http) {
        return authService.login(request, Device.of(http));
    }

    @PostMapping("/refresh")
    public TokenResponse refresh(@Valid @RequestBody RefreshTokenRequest request, HttpServletRequest http) {
        return authService.refresh(request, Device.of(http));
    }

    /** Idempotent: always 204, even for an unknown or already revoked token. */
    @PostMapping("/logout")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void logout(@Valid @RequestBody RefreshTokenRequest request) {
        authService.logout(request);
    }

    /** Always 202, whether or not the email matches an account (anti-enumeration). */
    @PostMapping("/forgot-password")
    @ResponseStatus(HttpStatus.ACCEPTED)
    public void forgotPassword(@Valid @RequestBody ForgotPasswordRequest request) {
        passwordResetService.requestReset(request);
    }

    @PostMapping("/reset-password")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void resetPassword(@Valid @RequestBody ResetPasswordRequest request) {
        passwordResetService.resetPassword(request);
    }

    /** BE-AUTH-08: 204 once verified, the waiting applications of a candidate being sent (BE-APP-11); 400 unknown token; 410 expired, used or superseded link. */
    @PostMapping("/verify-email")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void verifyEmail(@Valid @RequestBody VerifyEmailRequest request) {
        Account account = emailVerificationService.verify(request.token());
        if (account.getRole() == Role.CANDIDATE) {
            pendingApplications.submit(account.getId());
        }
    }

    /**
     * BE-AUTH-08: new verification link. Signed in: for the caller's account (409 if already verified).
     * Anonymous: for {@code email}, always 202 (anti-enumeration).
     */
    @PostMapping("/verify-email/resend")
    @ResponseStatus(HttpStatus.ACCEPTED)
    public void resendVerification(@AuthenticationPrincipal AuthenticatedUser user,
                                   @Valid @RequestBody(required = false) ResendVerificationRequest request) {
        if (user != null) {
            emailVerificationService.resendFor(user.id());
        } else if (request != null && request.email() != null && !request.email().isBlank()) {
            emailVerificationService.resendTo(request.email());
        } else {
            throw new ApiException(HttpStatus.BAD_REQUEST, "L'email est obligatoire");
        }
    }
}
