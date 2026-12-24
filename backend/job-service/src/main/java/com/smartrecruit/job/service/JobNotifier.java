package com.smartrecruit.job.service;

import com.smartrecruit.job.client.CompanyDirectoryClient;
import com.smartrecruit.job.client.NotificationClient;
import com.smartrecruit.job.model.Job;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.scheduling.annotation.Async;
import org.springframework.stereotype.Component;

import java.util.List;
import java.util.UUID;
import java.util.function.Function;

/** Tells recruiters about their offers, best effort and mostly in the background: to call once the change is committed. */
@Slf4j
@Component
@RequiredArgsConstructor
public class JobNotifier {

    private static final String APPROVAL = "JOB_APPROVAL";
    private static final int TITLE_MAX = 100;

    private final NotificationClient notifications;
    private final CompanyDirectoryClient companies;

    /** BE-JOB-15. */
    @Async
    public void approvalRequested(Job job) {
        notifications.notify(accounts(companies::ownersOf, job), APPROVAL,
                "Offre à valider : « " + title(job) + " »", "/recruiter/approvals");
    }

    /** BE-JOB-15. */
    @Async
    public void approvalDecided(UUID requester, Job job, boolean approved) {
        notifications.notify(List.of(requester), APPROVAL, approved
                        ? "Votre offre « " + title(job) + " » est validée"
                        : "Votre offre « " + title(job) + " » est à revoir : le motif est indiqué dans l'offre",
                "/recruiter/jobs/" + job.getId() + "/edit");
    }

    /**
     * BE-JOB-14: to the contact of the offer, or to the whole company when it has none. Not in the background: the
     * scheduler tries again when it returns false.
     */
    public boolean expiring(Job job) {
        List<UUID> recipients;
        try {
            recipients = job.getContactRecruiterId() != null ? List.of(job.getContactRecruiterId())
                    : companies.membersOf(job.getCompanyId());
        } catch (RuntimeException e) {
            log.warn("Destinataires introuvables pour l'offre {} : {}", job.getId(), e.getMessage());
            return false;
        }
        return notifications.notify(recipients, "JOB_EXPIRING", "Votre offre « " + title(job) + " » se clôture le "
                + "%1$td/%1$tm/%1$tY".formatted(job.getApplicationDeadline()), "/recruiter/jobs/" + job.getId() + "/edit");
    }

    /** BE-NOTIF-01: to the contact of the offer, or to the whole company when it has none. */
    @Async
    public void moderated(Job job) {
        List<UUID> recipients = job.getContactRecruiterId() != null ? List.of(job.getContactRecruiterId())
                : accounts(companies::membersOf, job);
        notifications.notify(recipients, "JOB_MODERATED", "Votre offre « " + title(job)
                + " » a été retirée par l'administration : le motif est indiqué dans vos offres", "/recruiter/jobs");
    }

    private static List<UUID> accounts(Function<UUID, List<UUID>> lookup, Job job) {
        try {
            return lookup.apply(job.getCompanyId());
        } catch (RuntimeException e) {
            log.warn("Destinataires introuvables pour l'offre {} : {}", job.getId(), e.getMessage());
            return List.of();
        }
    }

    private static String title(Job job) {
        return job.getTitle().length() > TITLE_MAX ? job.getTitle().substring(0, TITLE_MAX) + "…" : job.getTitle();
    }
}
