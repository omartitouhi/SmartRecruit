package com.smartrecruit.user.mail;

import com.smartrecruit.user.service.CompanyInvitationProperties;
import com.smartrecruit.user.service.MailCompanyInvitationNotifier;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.support.StaticListableBeanFactory;
import org.springframework.mail.MailSendException;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.time.Duration;
import java.util.ArrayList;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;

/**
 * BE-NOTIF-02: SMTP delivery through a mocked {@link JavaMailSender}, after commit, never failing the caller.
 */
class EmailSenderTest {

    private final JavaMailSender mailSender = mock(JavaMailSender.class);
    private final List<Runnable> queued = new ArrayList<>();
    private final MailDeliveryProperties properties =
            new MailDeliveryProperties(true, "SmartRecruit <no-reply@test>", "http://app.test/");

    @AfterEach
    void clearSynchronization() {
        if (TransactionSynchronizationManager.isSynchronizationActive()) {
            TransactionSynchronizationManager.clearSynchronization();
        }
    }

    private EmailSender sender(MailDeliveryProperties settings, JavaMailSender javaMailSender) {
        StaticListableBeanFactory beans = new StaticListableBeanFactory();
        if (javaMailSender != null) {
            beans.addBean("mailSender", javaMailSender);
        }
        ObjectProvider<JavaMailSender> provider = beans.getBeanProvider(JavaMailSender.class);
        return new EmailSender(provider, settings, queued::add);
    }

    private SimpleMailMessage sentMessage() {
        ArgumentCaptor<SimpleMailMessage> captor = ArgumentCaptor.forClass(SimpleMailMessage.class);
        verify(mailSender).send(captor.capture());
        return captor.getValue();
    }

    @Test
    void sendsAPlainTextMessageInTheBackground() {
        sender(properties, mailSender).send("bob@example.com", "Sujet", "Corps");
        verify(mailSender, never()).send(any(SimpleMailMessage.class));

        queued.forEach(Runnable::run);

        SimpleMailMessage message = sentMessage();
        assertThat(message.getFrom()).isEqualTo("SmartRecruit <no-reply@test>");
        assertThat(message.getTo()).containsExactly("bob@example.com");
        assertThat(message.getSubject()).isEqualTo("Sujet");
        assertThat(message.getText()).isEqualTo("Corps");
    }

    @Test
    void waitsForTheTransactionToCommit() {
        TransactionSynchronizationManager.initSynchronization();
        sender(properties, mailSender).send("bob@example.com", "Sujet", "Corps");
        assertThat(queued).isEmpty();

        TransactionSynchronizationManager.getSynchronizations().forEach(TransactionSynchronization::afterCommit);
        queued.forEach(Runnable::run);

        sentMessage();
    }

    @Test
    void smtpFailureIsOnlyLogged() {
        doThrow(new MailSendException("connexion refusée")).when(mailSender).send(any(SimpleMailMessage.class));
        sender(properties, mailSender).send("bob@example.com", "Sujet", "Corps");

        assertThatCode(() -> queued.forEach(Runnable::run)).doesNotThrowAnyException();
    }

    @Test
    void disabledDeliveryOrMissingSmtpOnlyLogs() {
        sender(new MailDeliveryProperties(false, null, null), mailSender).send("bob@example.com", "Sujet", "Corps");
        sender(properties, null).send("bob@example.com", "Sujet", "Corps");
        queued.forEach(Runnable::run);

        verify(mailSender, never()).send(any(SimpleMailMessage.class));
    }

    @Test
    void propertiesHaveSaneDefaults() {
        MailDeliveryProperties defaults = new MailDeliveryProperties(true, " ", null);
        assertThat(defaults.from()).isEqualTo("SmartRecruit <no-reply@smartrecruit.local>");
        assertThat(defaults.link("/x")).isEqualTo("http://localhost:5173/x");
        assertThat(properties.link("/verify-email")).isEqualTo("http://app.test/verify-email");
    }

    @Test
    void invitationEmailCarriesTheCompanyAndTheAcceptanceLink() {
        CompanyInvitationProperties invitations = new CompanyInvitationProperties(Duration.ofDays(7), "http://app.test/accept-invitation");
        new MailCompanyInvitationNotifier(sender(properties, mailSender), invitations)
                .sendInvitation("eve@example.com", "Acme Tech", "http://app.test/accept-invitation?token=xyz");
        queued.forEach(Runnable::run);

        SimpleMailMessage message = sentMessage();
        assertThat(message.getTo()).containsExactly("eve@example.com");
        assertThat(message.getSubject()).contains("Acme Tech");
        assertThat(message.getText()).contains("« Acme Tech »", "http://app.test/accept-invitation?token=xyz", "7 jours");
    }
}
