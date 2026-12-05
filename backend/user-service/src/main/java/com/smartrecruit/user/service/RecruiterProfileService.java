package com.smartrecruit.user.service;

import com.smartrecruit.user.dto.RecruiterProfileRequest;
import com.smartrecruit.user.dto.RecruiterProfileResponse;
import com.smartrecruit.user.exception.ApiException;
import com.smartrecruit.user.model.RecruiterProfile;
import com.smartrecruit.user.repository.RecruiterProfileRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.UUID;

/**
 * Personal profile of recruiters (BE-COMP-08). The profile id is always the account id of the token.
 */
@Service
@RequiredArgsConstructor
public class RecruiterProfileService {

    private final RecruiterProfileRepository repository;
    private final DeletedAccountGuard deletionGuard;

    /** Result of a create-or-replace, so the controller can answer 201 or 200. */
    public record SaveResult(RecruiterProfileResponse profile, boolean created) {
    }

    @Transactional
    public SaveResult createOrReplace(UUID accountId, RecruiterProfileRequest request) {
        deletionGuard.ensureNotDeleted(accountId);
        RecruiterProfile existing = repository.findById(accountId).orElse(null);
        boolean created = existing == null;
        RecruiterProfile profile = created ? RecruiterProfile.builder().id(accountId).build() : existing;

        profile.setFirstName(request.firstName().trim());
        profile.setLastName(request.lastName().trim());
        profile.setPhotoUrl(CandidateProfileService.blankToNull(request.photoUrl()));
        profile.setJobTitle(CandidateProfileService.blankToNull(request.jobTitle()));
        profile.setPhone(CandidateProfileService.blankToNull(request.phone()));
        profile.setLinkedinUrl(CandidateProfileService.blankToNull(request.linkedinUrl()));
        profile.setBio(CandidateProfileService.blankToNull(request.bio()));

        return new SaveResult(RecruiterProfileResponse.from(repository.saveAndFlush(profile)), created);
    }

    /** Own profile; 404 until it is created. */
    @Transactional(readOnly = true)
    public RecruiterProfileResponse getMine(UUID accountId) {
        return RecruiterProfileResponse.from(repository.findById(accountId)
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND,
                        "Profil recruteur introuvable : créez-le d'abord avec PUT /api/v1/users/recruiters/me")));
    }

    /** Profile of any recruiter as seen by the caller: candidates never get the phone number. */
    @Transactional(readOnly = true)
    public RecruiterProfileResponse view(UUID recruiterId, String callerRole) {
        RecruiterProfileResponse profile = repository.findById(recruiterId).map(RecruiterProfileResponse::from)
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "Profil recruteur introuvable"));
        return "CANDIDATE".equals(callerRole) ? profile.withoutPhone() : profile;
    }
}
