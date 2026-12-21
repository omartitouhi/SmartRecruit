package com.smartrecruit.user.dto;

import com.smartrecruit.user.model.CandidateProfile;
import jakarta.validation.constraints.NotNull;

/**
 * Which fields recruiters see (BE-USER-15), {@code true} = visible. Body of
 * {@code PUT /api/v1/users/candidates/me/visibility}: every setting is required, so that a forgotten one
 * never exposes a field by default. The contact email is always visible.
 */
public record ProfileVisibility(
        @NotNull(message = "Indiquez true ou false") Boolean phone,
        @NotNull(message = "Indiquez true ou false") Boolean location,
        @NotNull(message = "Indiquez true ou false") Boolean expectedSalary
) {

    /** Null columns (profiles older than the settings) read as visible, as they were until now. */
    public static ProfileVisibility from(CandidateProfile profile) {
        return new ProfileVisibility(!Boolean.FALSE.equals(profile.getPhoneVisible()),
                !Boolean.FALSE.equals(profile.getLocationVisible()),
                !Boolean.FALSE.equals(profile.getExpectedSalaryVisible()));
    }
}
