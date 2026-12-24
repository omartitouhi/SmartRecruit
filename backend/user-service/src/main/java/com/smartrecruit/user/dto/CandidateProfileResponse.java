package com.smartrecruit.user.dto;

import com.smartrecruit.user.model.CandidateLanguage;
import com.smartrecruit.user.model.CandidateProfile;
import com.smartrecruit.user.model.CandidateSkill;
import com.smartrecruit.user.model.CvAnalysisStatus;
import com.smartrecruit.user.model.Education;
import com.smartrecruit.user.model.Experience;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

/**
 * Public shape of {@link CandidateProfile}, as consumed by the frontend
 * (see {@code src/types/entities.ts} in {@code frontend/}).
 * Never exposes the internal {@code cvStorageKey}.
 */
@Getter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class CandidateProfileResponse {

    private UUID id;
    private String firstName;
    private String lastName;
    private String email;
    private String phone;
    private String location;
    /** Header of the profile (BE-USER-09). */
    private String headline;
    private String about;
    /** Read with a token, like the CV; null without photo. */
    private String photoUrl;
    private List<CandidateSkill> skills;
    private List<Experience> experiences;
    private List<Education> education;
    private List<CandidateLanguage> languages;
    /** BE-USER-12. */
    private List<CertificationResponse> certifications;
    /** BE-USER-14. */
    private List<String> softSkills;
    private List<String> interests;
    private String cvUrl;
    private Instant cvParsedAt;
    private CvAnalysisStatus cvAnalysisStatus;
    /** Why the file could not be read, told to the candidate only. */
    private String cvAnalysisError;
    /** Job preferences and availability (BE-USER-13), also shown to recruiters. */
    private CandidatePreferences preferences;
    /** What recruiters see (BE-USER-15), told to the candidate only: null in the view of the others. */
    private ProfileVisibility visibility;
    private Instant createdAt;
    private Instant updatedAt;

    /** true when the candidate exercised the right to be forgotten: every personal field is then null. */
    private boolean deleted;

    /** BE-APP-09: true when the identity is hidden by anonymous hiring; only skills, experiences and languages remain. */
    private boolean anonymous;

    /** Placeholder shown instead of a deleted profile (BE-USER-04): no personal data at all. */
    public static CandidateProfileResponse deletedAccount(UUID id) {
        return CandidateProfileResponse.builder().id(id).deleted(true).build();
    }

    /**
     * This profile without anything telling who the candidate is, or their age (BE-APP-09): the free texts and the
     * links go too, since they may name the candidate.
     */
    public CandidateProfileResponse anonymized() {
        return CandidateProfileResponse.builder()
                .id(id)
                .skills(skills)
                .experiences(experiences.stream()
                        .map(e -> Experience.builder().title(e.getTitle()).company(e.getCompany())
                                .startDate(e.getStartDate()).endDate(e.getEndDate()).build())
                        .toList())
                .education(List.of())
                .languages(languages)
                .certifications(List.of())
                .softSkills(List.of())
                .interests(List.of())
                .cvParsedAt(cvParsedAt)
                .cvAnalysisStatus(cvAnalysisStatus)
                .anonymous(true)
                .build();
    }

    static String photoUrl(CandidateProfile profile) {
        return profile.getPhotoVersion() == null ? null
                : "/api/v1/users/candidates/%s/photo?v=%s".formatted(profile.getId(), profile.getPhotoVersion());
    }

    public static CandidateProfileResponse from(CandidateProfile profile) {
        return CandidateProfileResponse.builder()
                .id(profile.getId())
                .firstName(profile.getFirstName())
                .lastName(profile.getLastName())
                .email(profile.getEmail())
                .phone(profile.getPhone())
                .location(profile.getLocation())
                .headline(profile.getHeadline())
                .about(profile.getAbout())
                .photoUrl(photoUrl(profile))
                .skills(List.copyOf(profile.getSkills()))
                .experiences(List.copyOf(profile.getExperiences()))
                .education(List.copyOf(profile.getEducation()))
                .languages(List.copyOf(profile.getLanguages()))
                .certifications(profile.getCertifications().stream().map(CertificationResponse::from).toList())
                .softSkills(List.copyOf(profile.getSoftSkills()))
                .interests(List.copyOf(profile.getInterests()))
                .cvUrl(profile.getCvUrl())
                .cvParsedAt(profile.getCvParsedAt())
                .cvAnalysisStatus(profile.analysisStatus())
                .cvAnalysisError(profile.getCvAnalysisError())
                .preferences(CandidatePreferences.from(profile))
                .visibility(ProfileVisibility.from(profile))
                .createdAt(profile.getCreatedAt())
                .updatedAt(profile.getUpdatedAt())
                .build();
    }

    /**
     * Profile as seen by recruiters and admins (BE-USER-15): the fields hidden by the candidate are null, as if
     * they had not been filled in. The email always stays, to contact the candidate.
     */
    public static CandidateProfileResponse forRecruiters(CandidateProfile profile) {
        CandidateProfileResponse view = from(profile);
        ProfileVisibility visibility = view.visibility;
        view.visibility = null;
        view.cvAnalysisError = null;
        if (!visibility.phone()) {
            view.phone = null;
        }
        if (!visibility.location()) {
            view.location = null;
        }
        if (!visibility.expectedSalary()) {
            view.preferences = view.preferences.withoutSalary();
        }
        return view;
    }
}
