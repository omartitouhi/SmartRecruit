package com.smartrecruit.user.service;

import com.smartrecruit.user.mail.EmailSender;
import org.springframework.stereotype.Component;

/**
 * Emails the invitation to join a company with its acceptance link (BE-NOTIF-02), in the background
 * and only once the invitation is committed.
 */
@Component
public class MailCompanyInvitationNotifier implements CompanyInvitationNotifier {

    private final EmailSender emailSender;
    private final long validityDays;

    public MailCompanyInvitationNotifier(EmailSender emailSender, CompanyInvitationProperties properties) {
        this.emailSender = emailSender;
        this.validityDays = properties.tokenTtl().toDays();
    }

    @Override
    public void sendInvitation(String email, String companyName, String acceptLink) {
        String subject = "Invitation à rejoindre l'équipe de recrutement de " + companyName + " sur SmartRecruit";
        String body = """
                Bonjour,

                Vous êtes invité(e) à rejoindre l'entreprise « %s » sur SmartRecruit pour publier des offres
                et suivre les candidatures avec le reste de l'équipe.

                Pour accepter l'invitation, connectez-vous (ou créez un compte recruteur avec cette adresse) puis ouvrez :

                %s

                Cette invitation est valable %d jours. Si vous ne vous attendiez pas à la recevoir, ignorez cet e-mail.

                L'équipe SmartRecruit

                --
                Cet e-mail a été envoyé automatiquement, merci de ne pas y répondre.
                """.formatted(companyName, acceptLink, validityDays);
        emailSender.send(email, subject, body);
    }
}
