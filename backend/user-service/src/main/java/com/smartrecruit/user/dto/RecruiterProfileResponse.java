package com.smartrecruit.user.dto;

import com.smartrecruit.user.model.RecruiterProfile;

import java.time.Instant;
import java.util.UUID;

/**
 * Public shape of {@link RecruiterProfile} (BE-COMP-08). {@code phone} is null when the caller is a
 * candidate.
 */
public record RecruiterProfileResponse(UUID id, String firstName, String lastName, String photoUrl,
                                       String jobTitle, String phone, String linkedinUrl, String bio,
                                       Instant createdAt, Instant updatedAt) {

    public static RecruiterProfileResponse from(RecruiterProfile profile) {
        return new RecruiterProfileResponse(profile.getId(), profile.getFirstName(), profile.getLastName(),
                profile.getPhotoUrl(), profile.getJobTitle(), profile.getPhone(), profile.getLinkedinUrl(),
                profile.getBio(), profile.getCreatedAt(), profile.getUpdatedAt());
    }

    /** Same profile without the phone number, for candidates. */
    public RecruiterProfileResponse withoutPhone() {
        return new RecruiterProfileResponse(id, firstName, lastName, photoUrl, jobTitle, null, linkedinUrl, bio,
                createdAt, updatedAt);
    }
}
