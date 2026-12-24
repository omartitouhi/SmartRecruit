package com.smartrecruit.application.service;

import com.smartrecruit.application.client.AccountDirectoryClient;
import com.smartrecruit.application.client.CompanyDirectoryClient;
import com.smartrecruit.application.client.JobDirectoryClient.JobSummary;
import com.smartrecruit.application.client.RecruiterSettingsClient;
import com.smartrecruit.application.client.RecruiterSettingsClient.RecruiterSettings;
import com.smartrecruit.application.mail.EmailSender;
import com.smartrecruit.application.mail.MailDeliveryProperties;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.scheduling.annotation.Async;
import org.springframework.stereotype.Component;

import java.util.Collection;
import java.util.List;
import java.util.Set;
import java.util.UUID;

/** Notifies recruiters in-app and by email, on the channels each of them kept (BE-COMP-10). Best effort. */
@Slf4j
@Component
@RequiredArgsConstructor
public class RecruiterNotifier {

    /** Events a recruiter can turn off, by channel, except JOB_MODERATED: a decision of the administration is always told. */
    public static final Set<String> TYPES = Set.of("APPLICATION_RECEIVED", "INTERVIEW_CONFIRMED", "JOB_EXPIRING", "JOB_APPROVAL",
            "JOB_MODERATED");

    private final NotificationService notifications;
    private final RecruiterSettingsClient settings;
    private final AccountDirectoryClient accounts;
    private final CompanyDirectoryClient companies;
    private final EmailSender emailSender;
    private final MailDeliveryProperties mail;

    /** A candidate applied: the contact of the offer is told, or the whole company when it has none. */
    @Async
    public void applicationReceived(JobSummary job) {
        List<UUID> recipients;
        try {
            recipients = job.contactRecruiterId() != null ? List.of(job.contactRecruiterId()) : companies.members(job.companyId());
        } catch (RuntimeException e) {
            log.warn("Nouvelle candidature non notifiée pour l'offre {} : {}", job.id(), e.getMessage());
            return;
        }
        send(recipients, "APPLICATION_RECEIVED", "Nouvelle candidature pour « " + job.title() + " »",
                "/recruiter/jobs/" + job.id() + "/candidates");
    }

    @Async
    public void notify(Collection<UUID> recruiters, String type, String message, String link) {
        send(recruiters, type, message, link);
    }

    private void send(Collection<UUID> recruiters, String type, String message, String link) {
        for (UUID recruiter : recruiters) {
            RecruiterSettings chosen = settings.of(recruiter);
            if (chosen.inApp(type)) {
                notifications.notify(recruiter, type, message, link);
            }
            if (!chosen.email(type)) {
                continue;
            }
            try {
                accounts.activeEmail(recruiter).ifPresent(email -> emailSender.send(email, message, body(message, link)));
            } catch (RuntimeException e) {
                log.warn("E-mail {} non envoyé au compte {} : {}", type, recruiter, e.getMessage());
            }
        }
    }

    private String body(String message, String link) {
        return """
                Bonjour,

                %s.

                Ouvrir dans SmartRecruit : %s

                Vous pouvez choisir vos notifications dans vos préférences.

                L'équipe SmartRecruit

                --
                Cet e-mail a été envoyé automatiquement, merci de ne pas y répondre.
                """.formatted(message, mail.link(link == null ? "/" : link));
    }
}
