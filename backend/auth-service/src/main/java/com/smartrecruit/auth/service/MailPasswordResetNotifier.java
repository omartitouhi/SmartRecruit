package com.smartrecruit.auth.service;

import com.smartrecruit.auth.config.AuthProperties;
import com.smartrecruit.auth.mail.EmailSender;
import com.smartrecruit.auth.mail.EmailTemplates;
import org.springframework.stereotype.Component;

/**
 * Emails the password reset link (BE-NOTIF-02), in the background and only once the token is committed.
 */
@Component
public class MailPasswordResetNotifier implements PasswordResetNotifier {

    private final EmailSender emailSender;
    private final long validityMinutes;

    public MailPasswordResetNotifier(EmailSender emailSender, AuthProperties properties) {
        this.emailSender = emailSender;
        this.validityMinutes = properties.passwordReset().tokenTtl().toMinutes();
    }

    @Override
    public void sendResetLink(String email, String resetLink) {
        emailSender.send(email, EmailTemplates.passwordResetSubject(),
                EmailTemplates.passwordResetBody(resetLink, validityMinutes));
    }
}
