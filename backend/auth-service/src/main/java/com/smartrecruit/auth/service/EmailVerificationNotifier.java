package com.smartrecruit.auth.service;

/**
 * Delivers the email verification link (BE-AUTH-08), by email ({@link MailEmailVerificationNotifier}).
 */
public interface EmailVerificationNotifier {

    void sendVerificationLink(String email, String verificationLink);
}
