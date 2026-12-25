package com.smartrecruit.application.service;

import com.smartrecruit.application.client.AccountDirectoryClient;
import com.smartrecruit.application.client.JobDirectoryClient;
import com.smartrecruit.application.client.RecruiterSettingsClient;
import com.smartrecruit.application.client.RecruiterSettingsClient.RecruiterSettings;
import com.smartrecruit.application.fairness.HumanReview;
import com.smartrecruit.application.mail.EmailSender;
import com.smartrecruit.application.mail.MailDeliveryProperties;
import com.smartrecruit.application.model.ApplicationStatus;
import com.smartrecruit.application.model.RejectionReason;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.scheduling.annotation.Async;
import org.springframework.stereotype.Component;

import java.time.Instant;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.List;
import java.util.Locale;
import java.util.UUID;

/**
 * Emails the candidate when a recruiter changes the status of an application (BE-NOTIF-02), next to the
 * in-app notification. Runs in the background and never fails the status change: the candidate's email
 * (auth-service) and the job title (job-service) are looked up here, any failure is only logged.
 * Also tells the hiring team that a candidate confirmed an interview slot (BE-INT-02).
 */
@Slf4j
@Component
@RequiredArgsConstructor
public class ApplicationStatusMailer {

    private final AccountDirectoryClient accounts;
    private final JobDirectoryClient jobs;
    private final EmailSender emailSender;
    private final MailDeliveryProperties mail;
    private final RecruiterSettingsClient settings;

    @Async
    public void statusChanged(UUID candidateId, UUID jobId, ApplicationStatus status, RejectionReason reason, String message) {
        try {
            accounts.activeEmail(candidateId).ifPresentOrElse(
                    email -> emailSender.send(email, subject(status), body(jobTitle(jobId), status, reason, message)),
                    () -> log.info("Pas d'e-mail de changement de statut : compte {} inconnu ou inactif", candidateId));
        } catch (RuntimeException e) {
            log.warn("E-mail de changement de statut non envoyé au compte {} : {}", candidateId, e.getMessage());
        }
    }

    /** BE-FAIR-03: answer to a request for a human review. */
    @Async
    public void humanReviewAnswered(UUID candidateId, UUID jobId, HumanReview.Outcome outcome, String message) {
        try {
            accounts.activeEmail(candidateId).ifPresent(email -> emailSender.send(email,
                    "Votre demande de revue humaine : réponse du recruteur", humanReviewBody(jobTitle(jobId), outcome, message)));
        } catch (RuntimeException e) {
            log.warn("E-mail de revue humaine non envoyé au compte {} : {}", candidateId, e.getMessage());
        }
    }

    /** BE-OFFER-02, BE-OFFER-04: news about an offer letter or the arrival that follows, without any detail of the terms. */
    @Async
    public void offerNews(UUID candidateId, String subject, String sentence, String link) {
        try {
            accounts.activeEmail(candidateId).ifPresent(email -> emailSender.send(email, subject, """
                    Bonjour,

                    %s.

                    Ouvrir dans SmartRecruit : %s

                    L'équipe SmartRecruit

                    --
                    Cet e-mail a été envoyé automatiquement, merci de ne pas y répondre.
                    """.formatted(sentence, mail.link(link))));
        } catch (RuntimeException e) {
            log.warn("E-mail de proposition non envoyé au compte {} : {}", candidateId, e.getMessage());
        }
    }

    String humanReviewBody(String jobTitle, HumanReview.Outcome outcome, String message) {
        return """
                Bonjour,

                Un recruteur a réexaminé votre candidature à %s : %s.

                Son explication :
                %s

                Suivez vos candidatures : %s

                L'équipe SmartRecruit

                --
                Cet e-mail a été envoyé automatiquement, merci de ne pas y répondre.
                """.formatted(jobTitle == null ? "une offre" : "l'offre « " + jobTitle + " »", switch (outcome) {
                    case CONFIRMED -> "rien ne change";
                    case SCORE_SET_ASIDE -> "votre score ne sera plus pris en compte";
                    case REOPENED -> "elle est de nouveau à l'étude";
                }, message, mail.link("/candidate/applications"));
    }

    static final DateTimeFormatter INTERVIEW_TIME = DateTimeFormatter
            .ofPattern("EEEE d MMMM yyyy 'à' HH:mm", Locale.FRENCH);

    /** BE-INT-02: one email per active recruiter account, in their time zone and unless they muted it (BE-COMP-10). */
    @Async
    public void interviewConfirmed(List<UUID> recruiterIds, UUID jobId, Instant startsAt) {
        String title = jobTitle(jobId);
        for (UUID recruiterId : recruiterIds) {
            try {
                RecruiterSettings chosen = settings.of(recruiterId);
                if (!chosen.email("INTERVIEW_CONFIRMED")) {
                    continue;
                }
                accounts.activeEmail(recruiterId).ifPresent(email -> emailSender.send(email,
                        "Entretien confirmé par le candidat", interviewConfirmedBody(title, jobId, startsAt, chosen.zone())));
            } catch (RuntimeException e) {
                log.warn("E-mail de confirmation d'entretien non envoyé au compte {} : {}", recruiterId, e.getMessage());
            }
        }
    }

    String interviewConfirmedBody(String jobTitle, UUID jobId, Instant startsAt, ZoneId zone) {
        String offer = jobTitle == null ? "une offre" : "l'offre « " + jobTitle + " »";
        return """
                Bonjour,

                Un candidat à %s a confirmé son entretien : %s.

                Retrouvez la candidature et le fichier agenda : %s

                L'équipe SmartRecruit

                --
                Cet e-mail a été envoyé automatiquement, merci de ne pas y répondre.
                """.formatted(offer, INTERVIEW_TIME.format(startsAt.atZone(zone)) + " (heure de " + city(zone) + ")", mail.link("/recruiter/jobs/" + jobId + "/candidates"));
    }

    /** {@code Africa/Tunis} → Tunis. */
    private static String city(ZoneId zone) {
        return zone.getId().substring(zone.getId().lastIndexOf('/') + 1).replace('_', ' ');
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

    String body(String jobTitle, ApplicationStatus status, RejectionReason reason, String message) {
        String offer = jobTitle == null ? "une offre" : "l'offre « " + jobTitle + " »";
        StringBuilder body = new StringBuilder("""
                Bonjour,

                Votre candidature à %s est désormais : %s.
                """.formatted(offer, label(status)));
        if (reason != null) {
            body.append("\nMotif : ").append(reason.label()).append(".\n");
        }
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
