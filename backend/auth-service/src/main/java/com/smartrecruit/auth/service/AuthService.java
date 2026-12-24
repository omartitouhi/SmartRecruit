package com.smartrecruit.auth.service;

import com.smartrecruit.auth.config.AuthProperties;
import com.smartrecruit.auth.dto.AccountResponse;
import com.smartrecruit.auth.dto.LoginRequest;
import com.smartrecruit.auth.dto.RefreshTokenRequest;
import com.smartrecruit.auth.dto.RegisterRequest;
import com.smartrecruit.auth.dto.TokenResponse;
import com.smartrecruit.auth.exception.ApiException;
import com.smartrecruit.auth.exception.EmailAlreadyUsedException;
import com.smartrecruit.auth.model.Account;
import com.smartrecruit.auth.model.AccountStatus;
import com.smartrecruit.auth.model.RefreshToken;
import com.smartrecruit.auth.model.Role;
import com.smartrecruit.auth.repository.AccountRepository;
import org.springframework.http.HttpStatus;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.Instant;
import java.util.Locale;
import java.util.Optional;
import java.util.UUID;

@Service
public class AuthService {

    static final String INVALID_CREDENTIALS = "Identifiants invalides";
    static final String ACCOUNT_DISABLED = "Ce compte est désactivé. Contactez un administrateur.";
    static final String ACCOUNT_LOCKED = "Trop de tentatives échouées, compte temporairement bloqué. Réessayez plus tard.";

    private final AccountRepository accountRepository;
    private final PasswordEncoder passwordEncoder;
    private final JwtService jwtService;
    private final RefreshTokenService refreshTokenService;
    private final EmailVerificationService emailVerificationService;
    private final TwoFactorService twoFactor;
    private final AuthProperties.Lockout lockout;
    private final Clock clock;
    // Compared against when the email is unknown so both failure paths cost one BCrypt check.
    private final String dummyPasswordHash;

    public AuthService(AccountRepository accountRepository, PasswordEncoder passwordEncoder, JwtService jwtService,
                       RefreshTokenService refreshTokenService, EmailVerificationService emailVerificationService,
                       TwoFactorService twoFactor,
                       AuthProperties properties, Clock clock) {
        this.accountRepository = accountRepository;
        this.passwordEncoder = passwordEncoder;
        this.jwtService = jwtService;
        this.refreshTokenService = refreshTokenService;
        this.emailVerificationService = emailVerificationService;
        this.twoFactor = twoFactor;
        this.lockout = properties.lockout();
        this.clock = clock;
        this.dummyPasswordHash = passwordEncoder.encode("dummy-password-for-timing");
    }

    @Transactional
    public AccountResponse register(RegisterRequest request) {
        if (request.role() == Role.ADMIN) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "Le rôle ADMIN ne peut pas être choisi à l'inscription");
        }
        String email = normalizeEmail(request.email());
        if (accountRepository.existsByEmail(email)) {
            throw new EmailAlreadyUsedException(email);
        }
        Account account = Account.builder()
                .email(email)
                .passwordHash(passwordEncoder.encode(request.password()))
                .role(request.role())
                .status(AccountStatus.ACTIVE)
                .emailVerified(!emailVerificationService.isRequired())
                .build();
        Account saved = accountRepository.save(account);
        if (!saved.isEmailVerified()) {
            emailVerificationService.sendLink(saved);
        }
        return AccountResponse.from(saved);
    }

    @Transactional(readOnly = true)
    public AccountResponse getAccount(UUID accountId) {
        return accountRepository.findById(accountId)
                .map(AccountResponse::from)
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "Compte introuvable"));
    }

    /**
     * 428 asks for the code of an account with two-factor authentication (BE-AUTH-09); a wrong code counts as a
     * failed attempt. Failed attempts must be persisted even though the method ends with an exception,
     * hence {@code noRollbackFor}.
     */
    @Transactional(noRollbackFor = ApiException.class)
    public TokenResponse login(LoginRequest request, Device device) {
        Instant now = clock.instant();
        Optional<Account> found = accountRepository.findByEmail(normalizeEmail(request.email()));
        if (found.isEmpty()) {
            passwordEncoder.matches(request.password(), dummyPasswordHash);
            throw invalidCredentials();
        }
        Account account = found.get();
        if (account.isLocked(now)) {
            throw new ApiException(HttpStatus.TOO_MANY_REQUESTS, ACCOUNT_LOCKED);
        }
        if (!passwordEncoder.matches(request.password(), account.getPasswordHash())) {
            registerFailedAttempt(account, now);
            throw invalidCredentials();
        }
        if (account.getStatus() == AccountStatus.DISABLED) {
            throw new ApiException(HttpStatus.UNAUTHORIZED, ACCOUNT_DISABLED);
        }
        if (account.getStatus() != AccountStatus.ACTIVE) {
            throw invalidCredentials();
        }
        if (account.hasTwoFactor()) {
            if (request.code() == null || request.code().isBlank()) {
                throw new ApiException(HttpStatus.PRECONDITION_REQUIRED, "Code de vérification requis");
            }
            if (!twoFactor.accept(account, request.code())) {
                registerFailedAttempt(account, now);
                throw new ApiException(HttpStatus.UNAUTHORIZED, "Code de vérification incorrect");
            }
        }
        account.setFailedLoginAttempts(0);
        account.setFirstFailedLoginAt(null);
        account.setLockedUntil(null);
        accountRepository.recordActivity(account.getId(), AccountStatus.ACTIVE, now);
        return issueTokens(account, null, device);
    }

    /**
     * Exchanges a refresh token for a new access token and a new refresh token (rotation).
     */
    @Transactional(noRollbackFor = ApiException.class)
    public TokenResponse refresh(RefreshTokenRequest request, Device device) {
        RefreshToken consumed = refreshTokenService.consume(request.refreshToken()).orElse(null);
        Account account = Optional.ofNullable(consumed).map(RefreshToken::getAccountId)
                .flatMap(accountRepository::findById)
                .orElseThrow(() -> new ApiException(HttpStatus.UNAUTHORIZED,
                        "Refresh token invalide, expiré ou révoqué. Veuillez vous reconnecter."));
        if (account.getStatus() != AccountStatus.ACTIVE) {
            throw new ApiException(HttpStatus.UNAUTHORIZED, ACCOUNT_DISABLED);
        }
        accountRepository.recordActivity(account.getId(), AccountStatus.ACTIVE, clock.instant());
        return issueTokens(account, consumed, device);
    }

    @Transactional
    public void logout(RefreshTokenRequest request) {
        refreshTokenService.revoke(request.refreshToken());
    }

    TokenResponse issueTokens(Account account, RefreshToken previous, Device device) {
        RefreshTokenService.Issued issued = refreshTokenService.issue(account.getId(), previous, device);
        String accessToken = jwtService.generateAccessToken(account, issued.sessionId());
        return TokenResponse.bearer(accessToken, issued.rawToken(), jwtService.getAccessTokenTtl().toSeconds());
    }

    private void registerFailedAttempt(Account account, Instant now) {
        Instant windowStart = account.getFirstFailedLoginAt();
        if (windowStart == null || windowStart.plus(lockout.window()).isBefore(now)) {
            account.setFailedLoginAttempts(1);
            account.setFirstFailedLoginAt(now);
        } else {
            account.setFailedLoginAttempts(account.getFailedLoginAttempts() + 1);
        }
        if (account.getFailedLoginAttempts() >= lockout.maxAttempts()) {
            account.setLockedUntil(now.plus(lockout.duration()));
            account.setFailedLoginAttempts(0);
            account.setFirstFailedLoginAt(null);
        }
    }

    private static ApiException invalidCredentials() {
        return new ApiException(HttpStatus.UNAUTHORIZED, INVALID_CREDENTIALS);
    }

    static String normalizeEmail(String email) {
        return email.trim().toLowerCase(Locale.ROOT);
    }
}
