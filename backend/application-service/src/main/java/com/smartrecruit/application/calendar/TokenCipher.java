package com.smartrecruit.application.calendar;

import javax.crypto.Cipher;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.SecureRandom;
import java.util.Base64;

/**
 * AES-256-GCM encryption at rest of the OAuth tokens (BE-INT-04) and of the hiring documents (BE-OFFER-03), same scheme as
 * the CV files of user-service (BE-SEC-01): {@code [version:1][iv:12][ciphertext + tag:16]}, in base64 for a text.
 */
public class TokenCipher {

    static final byte FORMAT_VERSION = 1;
    private static final String TRANSFORMATION = "AES/GCM/NoPadding";
    private static final int KEY_BYTES = 32;
    private static final int IV_BYTES = 12;
    private static final int TAG_BITS = 128;

    private final SecretKey key;
    private final SecureRandom secureRandom = new SecureRandom();

    /** @param base64Key 32 random bytes encoded in base64 ({@code openssl rand -base64 32}) */
    public TokenCipher(String base64Key) {
        byte[] raw;
        try {
            raw = Base64.getDecoder().decode(base64Key == null ? "" : base64Key.trim());
        } catch (IllegalArgumentException e) {
            throw new IllegalStateException("La clé de chiffrement n'est pas du base64 valide", e);
        }
        if (raw.length != KEY_BYTES) {
            throw new IllegalStateException("La clé de chiffrement doit contenir exactement 32 octets (AES-256), reçu "
                    + raw.length);
        }
        this.key = new SecretKeySpec(raw, "AES");
    }

    /** @return null for null */
    public String encrypt(String plaintext) {
        return plaintext == null ? null : Base64.getEncoder().encodeToString(encryptBytes(plaintext.getBytes(StandardCharsets.UTF_8)));
    }

    public byte[] encryptBytes(byte[] plaintext) {
        byte[] iv = new byte[IV_BYTES];
        secureRandom.nextBytes(iv);
        try {
            Cipher cipher = Cipher.getInstance(TRANSFORMATION);
            cipher.init(Cipher.ENCRYPT_MODE, key, new GCMParameterSpec(TAG_BITS, iv));
            byte[] ciphertext = cipher.doFinal(plaintext);
            return ByteBuffer.allocate(1 + IV_BYTES + ciphertext.length).put(FORMAT_VERSION).put(iv).put(ciphertext).array();
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException("Chiffrement impossible", e);
        }
    }

    /** @return null for null; @throws IllegalStateException if the value was altered or encrypted with another key */
    public String decrypt(String stored) {
        if (stored == null) {
            return null;
        }
        byte[] data;
        try {
            data = Base64.getDecoder().decode(stored);
        } catch (IllegalArgumentException e) {
            throw new IllegalStateException("Donnée chiffrée illisible", e);
        }
        return new String(decryptBytes(data), StandardCharsets.UTF_8);
    }

    /** @throws IllegalStateException if the content was altered or encrypted with another key */
    public byte[] decryptBytes(byte[] stored) {
        if (stored.length < 1 + IV_BYTES + TAG_BITS / 8 || stored[0] != FORMAT_VERSION) {
            throw new IllegalStateException("Donnée chiffrée illisible");
        }
        try {
            Cipher cipher = Cipher.getInstance(TRANSFORMATION);
            cipher.init(Cipher.DECRYPT_MODE, key, new GCMParameterSpec(TAG_BITS, stored, 1, IV_BYTES));
            return cipher.doFinal(stored, 1 + IV_BYTES, stored.length - 1 - IV_BYTES);
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException("Donnée chiffrée illisible", e);
        }
    }
}
