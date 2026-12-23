package com.smartrecruit.application.dto;

import com.smartrecruit.application.model.Referral;

import java.time.Instant;
import java.util.UUID;

/** A referral as seen by the company (BE-APP-10). */
public record ReferralResponse(UUID id, UUID jobId, String email, UUID referrerId, Instant createdAt) {

    public static ReferralResponse from(Referral referral) {
        return new ReferralResponse(referral.getId(), referral.getJobId(), referral.getEmail(), referral.getReferrerId(),
                referral.getCreatedAt());
    }
}
