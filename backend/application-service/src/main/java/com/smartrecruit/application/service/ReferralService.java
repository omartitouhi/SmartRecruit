package com.smartrecruit.application.service;

import com.smartrecruit.application.client.AccountDirectoryClient;
import com.smartrecruit.application.client.CompanyDirectoryClient;
import com.smartrecruit.application.client.JobDirectoryClient;
import com.smartrecruit.application.client.JobDirectoryClient.JobSummary;
import com.smartrecruit.application.dto.ReferralRequest;
import com.smartrecruit.application.exception.ApiException;
import com.smartrecruit.application.mail.EmailSender;
import com.smartrecruit.application.mail.MailDeliveryProperties;
import com.smartrecruit.application.model.Application;
import com.smartrecruit.application.model.ApplicationSource;
import com.smartrecruit.application.model.Referral;
import com.smartrecruit.application.repository.ReferralRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;

import java.time.Clock;
import java.util.List;
import java.util.Locale;
import java.util.UUID;

/** BE-APP-10: a recruiter recommends someone, who receives an invitation to apply by email. */
@Slf4j
@Service
@RequiredArgsConstructor
public class ReferralService {

    private static final String ALREADY_REFERRED = "Cette personne a déjà été cooptée pour cette offre";

    private final ReferralRepository referrals;
    private final JobDirectoryClient jobs;
    private final CompanyDirectoryClient companies;
    private final AccountDirectoryClient accounts;
    private final EmailSender emailSender;
    private final MailDeliveryProperties mail;
    private final Clock clock;

    /** 404 unknown offer, 403 offer of another company, 409 offer not published or person already referred for it. */
    public Referral refer(UUID recruiterId, ReferralRequest request) {
        JobSummary job = ownedJob(recruiterId, request.jobId());
        if (!"PUBLISHED".equals(job.status())) {
            throw new ApiException(HttpStatus.CONFLICT, "L'offre n'accepte pas de candidatures");
        }
        String email = normalized(request.email());
        if (referrals.findByJobIdAndEmail(job.id(), email).isPresent()) {
            throw new ApiException(HttpStatus.CONFLICT, ALREADY_REFERRED);
        }
        Referral saved;
        try {
            saved = referrals.saveAndFlush(Referral.builder().id(UUID.randomUUID()).jobId(job.id())
                    .companyId(job.companyId()).email(email).message(ApplicationService.blankToNull(request.message()))
                    .referrerId(recruiterId).createdAt(clock.instant()).build());
        } catch (DataIntegrityViolationException e) {
            throw new ApiException(HttpStatus.CONFLICT, ALREADY_REFERRED);
        }
        emailSender.send(email, "Une offre vous est recommandée : " + job.title(), body(job, saved.getMessage()));
        return saved;
    }

    public List<Referral> ofJob(UUID recruiterId, UUID jobId) {
        return referrals.findByJobIdOrderByCreatedAtDesc(ownedJob(recruiterId, jobId).id());
    }

    private JobSummary ownedJob(UUID recruiterId, UUID jobId) {
        JobSummary job = jobs.find(jobId).orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "Offre introuvable"));
        if (companies.findByMember(recruiterId).filter(company -> company.id().equals(job.companyId())).isEmpty()) {
            throw new ApiException(HttpStatus.FORBIDDEN, "Cette offre n'appartient pas à votre entreprise");
        }
        return job;
    }

    /**
     * Marks a new application as referred when the (verified) email of the account was recommended for the offer.
     * Without auth-service the application goes on, only not marked.
     */
    void link(Application application) {
        try {
            if (!referrals.existsByJobId(application.getJobId())) {
                return;
            }
            accounts.activeEmail(application.getCandidateId())
                    .flatMap(email -> referrals.findByJobIdAndEmail(application.getJobId(), normalized(email)))
                    .ifPresent(referral -> {
                        application.setReferredBy(referral.getReferrerId());
                        application.setSource(ApplicationSource.REFERRAL);
                        referral.setApplicationId(application.getId());
                        referrals.save(referral);
                    });
        } catch (RuntimeException e) {
            log.warn("Cooptation non vérifiée pour la candidature {} : {}", application.getId(), e.getMessage());
        }
    }

    private static String normalized(String email) {
        return email.strip().toLowerCase(Locale.ROOT);
    }

    private String body(JobSummary job, String message) {
        return """
                Bonjour,

                Un recruteur vous recommande l'offre « %s » sur SmartRecruit.
                %s
                Découvrir l'offre et postuler avec cette adresse e-mail : %s

                L'équipe SmartRecruit

                --
                Vous recevez cet e-mail parce qu'un recruteur a saisi votre adresse pour cette offre.
                """.formatted(job.title(), message == null ? "" : "\nSon message :\n" + message + "\n",
                mail.link("/jobs/" + job.id()));
    }
}
