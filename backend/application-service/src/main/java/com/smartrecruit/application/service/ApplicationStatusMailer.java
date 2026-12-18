package com.smartrecruit.application.service;

import com.smartrecruit.application.client.AccountDirectoryClient;
import com.smartrecruit.application.client.JobDirectoryClient;
import com.smartrecruit.application.mail.EmailSender;
import com.smartrecruit.application.mail.MailDeliveryProperties;
import com.smartrecruit.application.model.ApplicationStatus;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.scheduling.annotation.Async;
import org.springframework.stereotype.Component;

import java.util.UUID;

/**
 * Emails the candidate when a recruiter changes the status of an application (BE-NOTIF-02), next to the
 * in-app notification. Runs in the background and never fails the status change: the candidate's email
 * (auth-service) and the job title (job-service) are looked up here, any failure is only logged.
 */
@Slf4j
@Component
@RequiredArgsConstructor
public class ApplicationStatusMailer {

    private final AccountDirectoryClient accounts;
    private final JobDirectoryClient jobs;
    private final EmailSender emailSender;
    private final MailDeliveryProperties mail;

    @Async
    public void statusChanged(UUID candidateId, UUID jobId, ApplicationStatus status, String message) {
        try {
            accounts.activeEmail(candidateId).ifPresentOrElse(
                    email -> emailSender.send(email, subject(status), body(jobTitle(jobId), status, message)),
                    () -> log.info("Pas d'e-mail de changement de statut : compte {} inconnu ou inactif", candidateId));
        } catch (RuntimeException e) {
            log.warn("E-mail de changement de statut non envoyé au compte {} : {}", candidateId, e.getMessage());
        }
    }

    private String jobTitle(UUID jobId) {
        try {
            return jobs.find(jobId).map(JobDirectoryClient.JobSummary::title).orElse(null);
        } catch (RuntimeException e) {
            return null;
        }
    }

    static String label(ApplicationStatus status) {
        return switch (status) {
            case RECEIVED -> "reçue";
            case IN_REVIEW -> "en cours d'étude";
            case INTERVIEW -> "retenue pour un entretien";
            case ACCEPTED -> "acceptée";
            case REJECTED -> "non retenue";
            case WITHDRAWN -> "retirée";
        };
    }

    static String subject(ApplicationStatus status) {
        return "Votre candidature SmartRecruit : " + label(status);
    }

    String body(String jobTitle, ApplicationStatus status, String message) {
        String offer = jobTitle == null ? "une offre" : "l'offre « " + jobTitle + " »";
        StringBuilder body = new StringBuilder("""
                Bonjour,

                Votre candidature à %s est désormais : %s.
                """.formatted(offer, label(status)));
        if (message != null && !message.isBlank()) {
            body.append("\nMessage du recruteur :\n").append(message.strip()).append('\n');
        }
        body.append("""

                Suivez l'avancement de vos candidatures : %s

                L'équipe SmartRecruit

                --
                Cet e-mail a été envoyé automatiquement, merci de ne pas y répondre.
                """.formatted(mail.link("/candidate/applications")));
        return body.toString();
    }
}
