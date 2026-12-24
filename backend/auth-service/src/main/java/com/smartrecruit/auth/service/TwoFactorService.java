package com.smartrecruit.auth.service;

import com.smartrecruit.auth.exception.ApiException;
import com.smartrecruit.auth.model.Account;
import com.smartrecruit.auth.repository.AccountRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.time.Clock;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Locale;
import java.util.UUID;
import java.util.stream.Collectors;
import java.util.stream.IntStream;

/** BE-AUTH-09: two-factor authentication by application, with single-use backup codes. */
@Service
@RequiredArgsConstructor
public class TwoFactorService {

    private static final int BACKUP_CODES = 10;
    /** No 0/O nor 1/I/L, easily mistaken on paper. */
    private static final String ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
    private static final SecureRandom RANDOM = new SecureRandom();

    public record Status(boolean enabled, int backupCodesLeft) {
    }

    public record Setup(String secret, String otpauthUrl) {
    }

    public record BackupCodes(List<String> backupCodes) {
    }

    private final AccountRepository accounts;
    private final PasswordEncoder passwords;
    private final SecretCipher cipher;
    private final Clock clock;

    @Transactional(readOnly = true)
    public Status status(UUID accountId) {
        Account account = find(accountId);
        return new Status(account.hasTwoFactor(), hashes(account).size());
    }

    /** New secret to put in the application; nothing changes at sign-in until {@link #enable}. */
    @Transactional
    public Setup setup(UUID accountId) {
        Account account = find(accountId);
        requireDisabled(account);
        String secret = Totp.newSecret();
        account.setTotpSecret(cipher.encrypt(secret));
        String label = URLEncoder.encode("SmartRecruit:" + account.getEmail(), StandardCharsets.UTF_8).replace("+", "%20");
        return new Setup(secret, "otpauth://totp/" + label + "?secret=" + secret + "&issuer=SmartRecruit");
    }

    /** A first valid code proves the application is ready. The backup codes are only shown here. */
    @Transactional
    public BackupCodes enable(UUID accountId, String code) {
        Account account = find(accountId);
        requireDisabled(account);
        if (account.getTotpSecret() == null) {
            throw new ApiException(HttpStatus.CONFLICT, "Commencez par ajouter le compte à votre application");
        }
        if (!acceptTotp(account, normalize(code))) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "Code incorrect : vérifiez l'heure de votre téléphone et réessayez");
        }
        List<String> codes = IntStream.range(0, BACKUP_CODES).mapToObj(i -> newBackupCode()).toList();
        account.setBackupCodeHashes(codes.stream().map(TwoFactorService::normalize).map(SecureTokens::hash).collect(Collectors.joining(",")));
        account.setTotpEnabledAt(clock.instant());
        return new BackupCodes(codes);
    }

    /** The password is asked again: an unlocked computer is not enough. Idempotent once it is right. */
    @Transactional
    public void disable(UUID accountId, String password) {
        Account account = find(accountId);
        if (!passwords.matches(password, account.getPasswordHash())) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "Mot de passe incorrect");
        }
        account.clearTwoFactor();
    }

    /** Code of the application or backup code, each usable once; to call in a transaction. */
    boolean accept(Account account, String code) {
        String entered = normalize(code);
        if (acceptTotp(account, entered)) {
            return true;
        }
        List<String> left = new ArrayList<>(hashes(account));
        if (!left.remove(SecureTokens.hash(entered))) {
            return false;
        }
        account.setBackupCodeHashes(String.join(",", left));
        return true;
    }

    private boolean acceptTotp(Account account, String code) {
        long step = Totp.matchingStep(cipher.decrypt(account.getTotpSecret()), code, clock.instant(), account.getTotpLastStep());
        if (step < 0) {
            return false;
        }
        account.setTotpLastStep(step);
        return true;
    }

    private static List<String> hashes(Account account) {
        String stored = account.getBackupCodeHashes();
        return stored == null || stored.isEmpty() ? List.of() : Arrays.asList(stored.split(","));
    }

    private static String newBackupCode() {
        StringBuilder code = new StringBuilder(11);
        for (int i = 0; i < 10; i++) {
            code.append(i == 5 ? "-" : "").append(ALPHABET.charAt(RANDOM.nextInt(ALPHABET.length())));
        }
        return code.toString();
    }

    private static String normalize(String code) {
        return code.replaceAll("[\\s-]", "").toUpperCase(Locale.ROOT);
    }

    private static void requireDisabled(Account account) {
        if (account.hasTwoFactor()) {
            throw new ApiException(HttpStatus.CONFLICT, "La double authentification est déjà active");
        }
    }

    private Account find(UUID accountId) {
        return accounts.findById(accountId).orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "Compte introuvable"));
    }
}
