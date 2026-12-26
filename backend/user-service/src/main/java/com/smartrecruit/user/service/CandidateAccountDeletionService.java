package com.smartrecruit.user.service;

import com.smartrecruit.user.campaign.CampaignRecipientRepository;
import com.smartrecruit.user.dto.CandidateProfileResponse;
import com.smartrecruit.user.exception.ApiException;
import com.smartrecruit.user.gdpr.ErasureTriggers;
import com.smartrecruit.user.gdpr.GdprErasureProperties;
import com.smartrecruit.user.model.DeletedCandidate;
import com.smartrecruit.user.repository.CandidatePhotoRepository;
import com.smartrecruit.user.repository.CandidateProfileRepository;
import com.smartrecruit.user.repository.CompanyRepository;
import com.smartrecruit.user.repository.DeletedCandidateRepository;
import com.smartrecruit.user.repository.PortfolioRepository;
import com.smartrecruit.user.repository.RecruiterProfileRepository;
import com.smartrecruit.user.repository.RecruiterSettingsRepository;
import com.smartrecruit.user.repository.TalentEntryRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.Instant;
import java.util.UUID;

/**
 * Right to be forgotten (BE-USER-04): the candidate's personal data held by user-service — profile
 * and CV file — is removed immediately; only a tombstone without personal data is kept. The
 * erasure is then propagated to the other services (BE-SEC-02, {@code PersonalDataErasureProcessor}).
 * <p>
 * Recruiters go through the same flow (BE-COMP-08): their recruiter profile is deleted and they leave
 * their company; the propagation erases their account in auth-service (the other services hold no
 * data about a recruiter id, their erasure endpoints are idempotent).
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class CandidateAccountDeletionService {

    private final CandidateProfileRepository profileRepository;
    private final CandidatePhotoRepository photoRepository;
    private final PortfolioRepository portfolioRepository;
    private final TalentEntryRepository talentEntryRepository;
    private final CampaignRecipientRepository campaignRecipientRepository;
    private final RecruiterProfileRepository recruiterProfileRepository;
    private final RecruiterSettingsRepository recruiterSettingsRepository;
    private final CompanyRepository companyRepository;
    private final DeletedCandidateRepository deletedCandidateRepository;
    private final CandidateCvService cvService;
    private final Clock clock;
    private final GdprErasureProperties erasureProperties;
    private final ApplicationEventPublisher eventPublisher;

    /**
     * Idempotent: deleting an already deleted account does nothing more.
     *
     * @return {@code false} if the account was already deleted
     */
    @Transactional
    public boolean deleteAccount(UUID accountId) {
        if (deletedCandidateRepository.existsById(accountId)) {
            return false;
        }
        profileRepository.findById(accountId).ifPresent(profile -> {
            cvService.deleteFileAfterCommit(profile.getCvStorageKey());
            photoRepository.deleteById(accountId);
            portfolioRepository.deleteById(accountId);
            talentEntryRepository.deleteByCandidateId(accountId);
            campaignRecipientRepository.deleteByCandidateId(accountId);
            profileRepository.delete(profile);
        });
        recruiterProfileRepository.findById(accountId).ifPresent(recruiterProfileRepository::delete);
        companyRepository.findByMember(accountId).ifPresent(company -> {
            company.getMembers().remove(accountId);
            company.getOwners().remove(accountId);
        });
        recruiterSettingsRepository.deleteById(accountId);
        Instant now = clock.instant();
        deletedCandidateRepository.save(DeletedCandidate.builder()
                .id(accountId)
                .deletedAt(now)
                .eraseDeadline(now.plus(erasureProperties.deadline()))
                .build());
        // Propagation to auth-service and ai-service (BE-SEC-02), once this transaction is committed.
        eventPublisher.publishEvent(new ErasureTriggers.AccountDeletedEvent(accountId));
        log.info("Données personnelles du compte {} supprimées de user-service (droit à l'oubli)", accountId);
        return true;
    }

    /**
     * Candidate profile as seen by a recruiter or an admin, e.g. from an application.
     * Fields the candidate hides are left out (BE-USER-15).
     * A deleted account is shown as "compte supprimé" without any personal data.
     */
    @Transactional(readOnly = true)
    public CandidateProfileResponse viewCandidate(UUID candidateId) {
        if (deletedCandidateRepository.existsById(candidateId)) {
            return CandidateProfileResponse.deletedAccount(candidateId);
        }
        return profileRepository.findById(candidateId)
                .map(CandidateProfileResponse::forRecruiters)
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "Candidat introuvable"));
    }
}
