package com.smartrecruit.user.service;

import com.smartrecruit.user.dto.CandidateLanguageRequest;
import com.smartrecruit.user.dto.CandidatePreferences;
import com.smartrecruit.user.dto.CandidatePreferencesRequest;
import com.smartrecruit.user.dto.CandidateProfilePatchRequest;
import com.smartrecruit.user.dto.CandidateProfileRequest;
import com.smartrecruit.user.dto.CandidateProfileResponse;
import com.smartrecruit.user.dto.CandidateSkillRequest;
import com.smartrecruit.user.dto.CertificationRequest;
import com.smartrecruit.user.dto.EducationRequest;
import com.smartrecruit.user.dto.ExperienceRequest;
import com.smartrecruit.user.dto.ProfileVisibility;
import com.smartrecruit.user.exception.ApiException;
import com.smartrecruit.user.model.CandidateLanguage;
import com.smartrecruit.user.model.CandidateProfile;
import com.smartrecruit.user.model.CandidateSkill;
import com.smartrecruit.user.model.Certification;
import com.smartrecruit.user.repository.CandidateProfileRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;

@Service
@RequiredArgsConstructor
public class CandidateProfileService {

    private final CandidateProfileRepository profileRepository;
    private final TalentPoolService talentPool;
    private final DeletedAccountGuard deletionGuard;

    /** Result of a create-or-replace, so the controller can answer 201 or 200. */
    public record SaveResult(CandidateProfileResponse profile, boolean created) {
    }

    /**
     * Creates the profile of the given account or fully replaces it (BE-USER-01).
     * The profile id is always the account id carried by the access token.
     */
    @Transactional
    public SaveResult createOrReplace(UUID accountId, CandidateProfileRequest request) {
        deletionGuard.ensureNotDeleted(accountId);
        CandidateProfile existing = profileRepository.findById(accountId).orElse(null);
        boolean created = existing == null;
        CandidateProfile profile = created ? CandidateProfile.builder().id(accountId).build() : existing;

        profile.setFirstName(request.firstName().trim());
        profile.setLastName(request.lastName().trim());
        profile.setEmail(request.email().trim().toLowerCase(Locale.ROOT));
        profile.setPhone(blankToNull(request.phone()));
        profile.setLocation(blankToNull(request.location()));
        CandidateProfile.replace(profile.getSkills(), skills(request.skills()));
        CandidateProfile.replace(profile.getLanguages(), languages(request.languages()));
        CandidateProfile.replace(profile.getExperiences(),
                nullToEmpty(request.experiences()).stream().map(ExperienceRequest::toEntity).toList());
        CandidateProfile.replace(profile.getEducation(),
                nullToEmpty(request.education()).stream().map(EducationRequest::toEntity).toList());

        profile.setHeadline(blankToNull(request.headline()));
        profile.setAbout(blankToNull(request.about()));
        CandidateProfile.replace(profile.getCertifications(), certifications(request.certifications()));
        CandidateProfile.replace(profile.getSoftSkills(), distinctNames(request.softSkills()));
        CandidateProfile.replace(profile.getInterests(), distinctNames(request.interests()));

        CandidateProfile saved = profileRepository.saveAndFlush(profile);
        return new SaveResult(CandidateProfileResponse.from(saved), created);
    }

    @Transactional(readOnly = true)
    public CandidateProfileResponse get(UUID accountId) {
        return CandidateProfileResponse.from(findOrThrow(accountId));
    }

    /**
     * Partial update (BE-USER-03): only the fields present in the request body are modified.
     * {@code updatedAt} is refreshed by the entity's {@code @PreUpdate} hook.
     */
    @Transactional
    public CandidateProfileResponse patch(UUID accountId, CandidateProfilePatchRequest request) {
        CandidateProfile profile = findOrThrow(accountId);

        if (request.has("firstName")) {
            profile.setFirstName(request.firstName().trim());
        }
        if (request.has("lastName")) {
            profile.setLastName(request.lastName().trim());
        }
        if (request.has("email")) {
            profile.setEmail(request.email().trim().toLowerCase(Locale.ROOT));
        }
        if (request.has("phone")) {
            profile.setPhone(blankToNull(request.phone()));
        }
        if (request.has("location")) {
            profile.setLocation(blankToNull(request.location()));
        }
        if (request.has("skills")) {
            CandidateProfile.replace(profile.getSkills(), skills(request.skills()));
        }
        if (request.has("languages")) {
            CandidateProfile.replace(profile.getLanguages(), languages(request.languages()));
        }
        if (request.has("experiences")) {
            CandidateProfile.replace(profile.getExperiences(),
                    nullToEmpty(request.experiences()).stream().map(ExperienceRequest::toEntity).toList());
        }
        if (request.has("education")) {
            CandidateProfile.replace(profile.getEducation(),
                    nullToEmpty(request.education()).stream().map(EducationRequest::toEntity).toList());
        }
        if (request.has("headline")) {
            profile.setHeadline(blankToNull(request.headline()));
        }
        if (request.has("about")) {
            profile.setAbout(blankToNull(request.about()));
        }
        if (request.has("certifications")) {
            CandidateProfile.replace(profile.getCertifications(), certifications(request.certifications()));
        }
        if (request.has("softSkills")) {
            CandidateProfile.replace(profile.getSoftSkills(), distinctNames(request.softSkills()));
        }
        if (request.has("interests")) {
            CandidateProfile.replace(profile.getInterests(), distinctNames(request.interests()));
        }
        return CandidateProfileResponse.from(profileRepository.saveAndFlush(profile));
    }

    /** Which fields recruiters see (BE-USER-15) and whether the talent search lists the candidate (BE-USER-06). */
    @Transactional
    public CandidateProfileResponse updateVisibility(UUID accountId, ProfileVisibility visibility) {
        CandidateProfile profile = findOrThrow(accountId);
        profile.setPhoneVisible(visibility.phone());
        profile.setLocationVisible(visibility.location());
        profile.setExpectedSalaryVisible(visibility.expectedSalary());
        profile.setSearchable(visibility.searchable());
        if (!visibility.searchable()) {
            talentPool.forget(accountId);
        }
        return CandidateProfileResponse.from(profileRepository.saveAndFlush(profile));
    }

    /**
     * Replaces the job preferences and availability of the candidate (BE-USER-13). Lists are trimmed and
     * de-duplicated; absent values are cleared.
     */
    @Transactional
    public CandidateProfileResponse updatePreferences(UUID accountId, CandidatePreferencesRequest request) {
        CandidateProfile profile = findOrThrow(accountId);
        CandidateProfile.replace(profile.getTargetTitles(), trimDistinct(request.targetTitles()));
        CandidateProfile.replace(profile.getContractTypes(), distinct(request.contractTypes()));
        profile.setExpectedSalary(request.expectedSalary());
        CandidateProfile.replace(profile.getWorkModes(), distinct(request.remote()));
        CandidateProfile.replace(profile.getPreferredLocations(), trimDistinct(request.locations()));
        profile.setWillingToRelocate(Boolean.TRUE.equals(request.willingToRelocate()));
        profile.setAvailability(request.availability());
        profile.setAvailableFrom(request.availableFrom());
        profile.setNoticePeriodWeeks(request.noticePeriodWeeks());
        return CandidateProfileResponse.from(profileRepository.saveAndFlush(profile));
    }

    /** Preferences read by ai-service for recommendations (AI-REC-05); 404 if there is no profile. */
    @Transactional(readOnly = true)
    public CandidatePreferences preferences(UUID candidateId) {
        return CandidatePreferences.from(profileRepository.findById(candidateId)
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "Profil candidat introuvable")));
    }

    private CandidateProfile findOrThrow(UUID accountId) {
        return profileRepository.findById(accountId)
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND,
                        "Profil candidat introuvable : créez-le d'abord avec PUT /api/v1/users/candidates/me"));
    }

    /** BE-USER-10: trimmed, one entry per name (case-insensitive, the first one wins). */
    static List<CandidateSkill> skills(List<CandidateSkillRequest> requests) {
        Map<String, CandidateSkill> byName = new LinkedHashMap<>();
        nullToEmpty(requests).stream().map(CandidateSkillRequest::toEntity)
                .forEach(skill -> byName.putIfAbsent(skill.getName().toLowerCase(Locale.ROOT), skill));
        return List.copyOf(byName.values());
    }

    /** BE-USER-11: trimmed, one entry per language (case-insensitive, the first one wins). */
    static List<CandidateLanguage> languages(List<CandidateLanguageRequest> requests) {
        Map<String, CandidateLanguage> byName = new LinkedHashMap<>();
        nullToEmpty(requests).stream().map(CandidateLanguageRequest::toEntity)
                .forEach(language -> byName.putIfAbsent(language.getLanguage().toLowerCase(Locale.ROOT), language));
        return List.copyOf(byName.values());
    }

    private static List<Certification> certifications(List<CertificationRequest> requests) {
        return nullToEmpty(requests).stream().map(CertificationRequest::toEntity).toList();
    }

    /** BE-USER-14: trimmed, one entry per name (case-insensitive, the first one wins). */
    static List<String> distinctNames(List<String> values) {
        Map<String, String> byName = new LinkedHashMap<>();
        nullToEmpty(values).stream().map(String::trim)
                .forEach(value -> byName.putIfAbsent(value.toLowerCase(Locale.ROOT), value));
        return List.copyOf(byName.values());
    }

    static String blankToNull(String value) {
        return value == null || value.isBlank() ? null : value.trim();
    }

    static List<String> trimDistinct(List<String> values) {
        return nullToEmpty(values).stream().map(String::trim).distinct().toList();
    }

    static <T> List<T> distinct(List<T> values) {
        return nullToEmpty(values).stream().distinct().toList();
    }

    static <T> List<T> nullToEmpty(List<T> values) {
        return values == null ? List.of() : values;
    }
}
