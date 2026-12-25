package com.smartrecruit.auth.service;

import com.smartrecruit.auth.config.AuthProperties;
import com.smartrecruit.auth.exception.ApiException;
import com.smartrecruit.auth.model.Account;
import com.smartrecruit.auth.model.AccountStatus;
import com.smartrecruit.auth.model.EmailVerificationToken;
import com.smartrecruit.auth.repository.AccountRepository;
import com.smartrecruit.auth.repository.EmailVerificationTokenRepository;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.util.UriComponentsBuilder;

import java.time.Clock;
import java.time.Instant;
import java.util.UUID;

/**
 * Email verification (BE-AUTH-08): a single-use link valid 24 hours is emailed at sign-up and on
 * request. Opening it marks the account verified; the next access token (login or refresh) then
 * carries {@code emailVerified=true}, which job-service and application-service require to publish
 * or apply.
 */
@Service
public class EmailVerificationService {

    static final String INVALID_LINK = "Lien de vérification invalide";
    static final String EXPIRED_LINK = "Ce lien de vérification a expiré. Demandez-en un nouveau.";
    static final String USED_LINK = "Ce lien de vérification a déjà été utilisé ou remplacé par un lien plus récent.";
    static final String ALREADY_VERIFIED = "Votre adresse e-mail est déjà vérifiée";

    private final AccountRepository accountRepository;
    private final EmailVerificationTokenRepository tokenRepository;
    private final EmailVerificationNotifier notifier;
    private final AuthProperties.EmailVerification settings;
    private final Clock clock;

    public EmailVerificationService(AccountRepository accountRepository, EmailVerificationTokenRepository tokenRepository,
                                    EmailVerificationNotifier notifier, AuthProperties properties, Clock clock) {
        this.accountRepository = accountRepository;
        this.tokenRepository = tokenRepository;
        this.notifier = notifier;
        this.settings = properties.emailVerification();
        this.clock = clock;
    }

    /** Whether a new account must confirm its email before applying or publishing. */
    public boolean isRequired() {
        return settings.required();
    }

    /** Emails a fresh link to an unverified account, invalidating the previous ones. */
    @Transactional
    public void sendLink(Account account) {
        Instant now = clock.instant();
        tokenRepository.invalidateAllPending(account.getId(), now);
        String rawToken = SecureTokens.generate();
        tokenRepository.save(EmailVerificationToken.builder()
                .tokenHash(SecureTokens.hash(rawToken))
                .accountId(account.getId())
                .expiresAt(now.plus(settings.tokenTtl()))
                .build());
        String link = UriComponentsBuilder.fromUriString(settings.linkBaseUrl())
                .queryParam("token", rawToken)
                .toUriString();
        notifier.sendVerificationLink(account.getEmail(), link);
    }

    /** @return the verified account; 400 for an unknown token, 410 for an expired, used or superseded one */
    @Transactional(noRollbackFor = ApiException.class)
    public Account verify(String rawToken) {
        Instant now = clock.instant();
        EmailVerificationToken token = tokenRepository.findByTokenHash(SecureTokens.hash(rawToken.trim()))
                .orElseThrow(() -> new ApiException(HttpStatus.BAD_REQUEST, INVALID_LINK));
        if (token.getUsedAt() != null) {
            throw new ApiException(HttpStatus.GONE, USED_LINK);
        }
        if (!token.getExpiresAt().isAfter(now)) {
            throw new ApiException(HttpStatus.GONE, EXPIRED_LINK);
        }
        Account account = accountRepository.findById(token.getAccountId())
                .filter(found -> found.getStatus() == AccountStatus.ACTIVE)
                .orElseThrow(() -> new ApiException(HttpStatus.BAD_REQUEST, INVALID_LINK));
        token.setUsedAt(now);
        account.setEmailVerified(true);
        return account;
    }

    /** Signed-in caller: 409 if already verified. */
    @Transactional
    public void resendFor(UUID accountId) {
        Account account = accountRepository.findById(accountId)
                .filter(found -> found.getStatus() == AccountStatus.ACTIVE)
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "Compte introuvable"));
        if (account.isEmailVerified()) {
            throw new ApiException(HttpStatus.CONFLICT, ALREADY_VERIFIED);
        }
        sendLink(account);
    }

    /** Anonymous caller: silently does nothing for an unknown, inactive or verified email (anti-enumeration). */
    @Transactional
    public void resendTo(String email) {
        accountRepository.findByEmail(AuthService.normalizeEmail(email))
                .filter(account -> account.getStatus() == AccountStatus.ACTIVE && !account.isEmailVerified())
                .ifPresent(this::sendLink);
    }
}
