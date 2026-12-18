package com.smartrecruit.auth.service;

import com.smartrecruit.auth.config.AuthProperties;
import com.smartrecruit.auth.mail.EmailSender;
import com.smartrecruit.auth.mail.EmailTemplates;
import org.springframework.stereotype.Component;

/**
 * Emails the verification link sent at sign-up or on request (BE-AUTH-08).
 */
@Component
public class MailEmailVerificationNotifier implements EmailVerificationNotifier {

    private final EmailSender emailSender;
    private final long validityHours;

    public MailEmailVerificationNotifier(EmailSender emailSender, AuthProperties properties) {
        this.emailSender = emailSender;
        this.validityHours = properties.emailVerification().tokenTtl().toHours();
    }

    @Override
    public void sendVerificationLink(String email, String verificationLink) {
        emailSender.send(email, EmailTemplates.verificationSubject(),
                EmailTemplates.verificationBody(verificationLink, validityHours));
    }
}
