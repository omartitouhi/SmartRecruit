package com.smartrecruit.user.dto;

import com.smartrecruit.user.model.CandidateLanguage;
import com.smartrecruit.user.model.CandidateProfile;
import com.smartrecruit.user.model.CandidateSkill;
import com.smartrecruit.user.model.CvAnalysisStatus;

import java.time.Instant;
import java.util.List;

/**
 * Whether a candidate can apply, as asked by application-service before accepting an application:
 * {@code profileComplete} means first name, last name and email are filled in. {@code skills} are the
 * declared skills with their level (BE-USER-10), passed on to ai-service for the weighted score (AI-MATCH-05);
 * {@code languages} are the spoken languages with their CEFR level (BE-USER-11), for its languages criterion (AI-MATCH-06).
 */
public record CandidateReadinessResponse(boolean profileComplete, boolean hasCv, CvAnalysisStatus cvAnalysisStatus,
                                         Instant cvParsedAt, List<CandidateSkill> skills,
                                         List<CandidateLanguage> languages) {

    public static CandidateReadinessResponse from(CandidateProfile profile) {
        boolean complete = isFilled(profile.getFirstName()) && isFilled(profile.getLastName())
                && isFilled(profile.getEmail());
        return new CandidateReadinessResponse(complete, profile.getCvStorageKey() != null,
                profile.analysisStatus(), profile.getCvParsedAt(), List.copyOf(profile.getSkills()),
                List.copyOf(profile.getLanguages()));
    }

    private static boolean isFilled(String value) {
        return value != null && !value.isBlank();
    }
}
