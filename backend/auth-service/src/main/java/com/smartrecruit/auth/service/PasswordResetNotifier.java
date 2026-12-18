package com.smartrecruit.auth.service;

/**
 * Delivers the password reset link to the user, by email since BE-NOTIF-02
 * ({@link MailPasswordResetNotifier}).
 */
public interface PasswordResetNotifier {

    void sendResetLink(String email, String resetLink);
}
