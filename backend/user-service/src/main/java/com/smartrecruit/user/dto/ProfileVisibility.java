package com.smartrecruit.user.dto;

import com.smartrecruit.user.model.CandidateProfile;
import jakarta.validation.constraints.NotNull;

/**
 * Which fields recruiters see (BE-USER-15), {@code true} = visible, and whether they find the candidate in the
 * talent search without an application ({@code searchable}, BE-USER-06). Body of
 * {@code PUT /api/v1/users/candidates/me/visibility}: every setting is required, so that a forgotten one
 * never exposes a field by default. The contact email is always visible.
 */
public record ProfileVisibility(
        @NotNull(message = "Indiquez true ou false") Boolean phone,
        @NotNull(message = "Indiquez true ou false") Boolean location,
        @NotNull(message = "Indiquez true ou false") Boolean expectedSalary,
        @NotNull(message = "Indiquez true ou false") Boolean searchable
) {

    /**
     * Null columns (profiles older than the settings) read as visible, as they were until now;
     * the talent search needs an explicit yes.
     */
    public static ProfileVisibility from(CandidateProfile profile) {
        return new ProfileVisibility(!Boolean.FALSE.equals(profile.getPhoneVisible()),
                !Boolean.FALSE.equals(profile.getLocationVisible()),
                !Boolean.FALSE.equals(profile.getExpectedSalaryVisible()),
                Boolean.TRUE.equals(profile.getSearchable()));
    }
}
