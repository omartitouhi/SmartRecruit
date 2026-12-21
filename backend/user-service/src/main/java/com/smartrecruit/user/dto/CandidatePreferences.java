package com.smartrecruit.user.dto;

import com.smartrecruit.user.model.Availability;
import com.smartrecruit.user.model.CandidateProfile;
import com.smartrecruit.user.model.ContractType;
import com.smartrecruit.user.model.WorkMode;

import java.time.LocalDate;
import java.util.List;

/**
 * Job preferences and availability of a candidate (BE-USER-13), as returned in the profile (candidate,
 * recruiters) and to ai-service ({@code GET /internal/v1/candidates/{id}/preferences}, for AI-REC-05).
 * Lists are never null; {@code availability} is null until the candidate sets it.
 */
public record CandidatePreferences(List<String> targetTitles, List<ContractType> contractTypes,
                                   Integer expectedSalary, List<WorkMode> remote, List<String> locations,
                                   boolean willingToRelocate, Availability availability, LocalDate availableFrom,
                                   Integer noticePeriodWeeks) {

    public static CandidatePreferences from(CandidateProfile profile) {
        return new CandidatePreferences(List.copyOf(profile.getTargetTitles()), List.copyOf(profile.getContractTypes()),
                profile.getExpectedSalary(), List.copyOf(profile.getWorkModes()),
                List.copyOf(profile.getPreferredLocations()), Boolean.TRUE.equals(profile.getWillingToRelocate()),
                profile.getAvailability(), profile.getAvailableFrom(), profile.getNoticePeriodWeeks());
    }

    /** Same preferences for recruiters when the candidate hides the salary (BE-USER-15). */
    public CandidatePreferences withoutSalary() {
        return new CandidatePreferences(targetTitles, contractTypes, null, remote, locations, willingToRelocate,
                availability, availableFrom, noticePeriodWeeks);
    }
}
