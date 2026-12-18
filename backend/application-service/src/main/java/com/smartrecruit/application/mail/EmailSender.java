package com.smartrecruit.application.mail;

import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.mail.MailException;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.util.concurrent.Executor;
import java.util.concurrent.Executors;

/**
 * Best-effort delivery of plain-text emails (BE-NOTIF-02). Sending happens in the background and,
 * inside a transaction, only once it has committed: a slow or unreachable SMTP server never delays
 * nor fails the business action, the error is only logged (without the body, which may hold a token).
 */
@Slf4j
@Component
public class EmailSender {

    private final ObjectProvider<JavaMailSender> mailSender;
    private final MailDeliveryProperties properties;
    private final Executor executor;

    @Autowired
    public EmailSender(ObjectProvider<JavaMailSender> mailSender, MailDeliveryProperties properties) {
        this(mailSender, properties, Executors.newVirtualThreadPerTaskExecutor());
    }

    EmailSender(ObjectProvider<JavaMailSender> mailSender, MailDeliveryProperties properties, Executor executor) {
        this.mailSender = mailSender;
        this.properties = properties;
        this.executor = executor;
    }

    public MailDeliveryProperties properties() {
        return properties;
    }

    public void send(String to, String subject, String body) {
        Runnable delivery = () -> deliver(to, subject, body);
        if (TransactionSynchronizationManager.isSynchronizationActive()) {
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public void afterCommit() {
                    executor.execute(delivery);
                }
            });
        } else {
            executor.execute(delivery);
        }
    }

    private void deliver(String to, String subject, String body) {
        JavaMailSender sender = properties.enabled() ? mailSender.getIfAvailable() : null;
        if (sender == null) {
            log.info("[DEV] Envoi d'e-mail désactivé, message pour {} : {}\n{}", to, subject, body);
            return;
        }
        SimpleMailMessage message = new SimpleMailMessage();
        message.setFrom(properties.from());
        message.setTo(to);
        message.setSubject(subject);
        message.setText(body);
        try {
            sender.send(message);
            log.debug("E-mail « {} » envoyé", subject);
        } catch (MailException | IllegalStateException e) {
            log.warn("Échec de l'envoi de l'e-mail « {} » : {}", subject, e.getMessage());
        }
    }
}
