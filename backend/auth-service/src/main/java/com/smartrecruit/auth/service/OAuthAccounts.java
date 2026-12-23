package com.smartrecruit.auth.service;

import com.smartrecruit.auth.dto.TokenResponse;
import com.smartrecruit.auth.exception.ApiException;
import com.smartrecruit.auth.model.Account;
import com.smartrecruit.auth.model.AccountStatus;
import com.smartrecruit.auth.model.Role;
import com.smartrecruit.auth.oauth.OAuthIdentity;
import com.smartrecruit.auth.oauth.OAuthIdentityRepository;
import com.smartrecruit.auth.repository.AccountRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.util.UUID;

/**
 * Account of a Google or LinkedIn user (BE-AUTH-07): already linked, else the one with the same verified email, else a
 * new one. The code of BE-AUTH-09 is not asked here: it protects the password, and the provider has its own second step.
 */
@Service
@RequiredArgsConstructor
public class OAuthAccounts {

    private final AccountRepository accounts;
    private final OAuthIdentityRepository identities;
    private final PasswordEncoder passwords;
    private final RefreshTokenService refreshTokens;
    private final AuthService auth;
    private final Clock clock;

    @Transactional
    public TokenResponse signIn(String provider, String subject, String rawEmail, Role role, Device device) {
        String email = AuthService.normalizeEmail(rawEmail);
        Account account = identities.findByProviderAndSubject(provider, subject)
                .flatMap(identity -> accounts.findById(identity.getAccountId()))
                .orElseGet(() -> link(provider, subject, email, role));
        if (account.getStatus() != AccountStatus.ACTIVE) {
            throw new ApiException(HttpStatus.UNAUTHORIZED, AuthService.ACCOUNT_DISABLED);
        }
        accounts.recordActivity(account.getId(), AccountStatus.ACTIVE, clock.instant());
        return auth.issueTokens(account, null, device);
    }

    private Account link(String provider, String subject, String email, Role role) {
        Account account = accounts.findByEmail(email).orElse(null);
        if (account == null) {
            if (role == null) {
                throw new ApiException(HttpStatus.NOT_FOUND, "Aucun compte avec cette adresse : créez-le d'abord");
            }
            account = accounts.save(Account.builder().email(email).passwordHash(unusablePassword()).role(role)
                    .status(AccountStatus.ACTIVE).emailVerified(true).build());
        } else if (!account.isEmailVerified()) {
            // Someone may have signed up with this address without owning it: their password and sessions stop here.
            account.setPasswordHash(unusablePassword());
            account.clearTwoFactor();
            account.setEmailVerified(true);
            accounts.saveAndFlush(account);
            refreshTokens.revokeAll(account.getId());
        }
        identities.save(new OAuthIdentity(UUID.randomUUID(), provider, subject, account.getId(), clock.instant()));
        return account;
    }

    /** « Mot de passe oublié » sets a real one. */
    private String unusablePassword() {
        return passwords.encode(SecureTokens.generate());
    }
}
