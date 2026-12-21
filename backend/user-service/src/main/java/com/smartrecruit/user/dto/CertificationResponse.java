package com.smartrecruit.user.dto;

import com.smartrecruit.user.model.Certification;

import java.time.LocalDate;
import java.time.ZoneOffset;

/** Certification of a profile (BE-USER-12); {@code expired} from the day after {@code expiresAt} (UTC). */
public record CertificationResponse(String name, String issuer, LocalDate issuedAt, LocalDate expiresAt,
                                    String credentialUrl, boolean expired) {

    public static CertificationResponse from(Certification certification) {
        LocalDate expiresAt = certification.getExpiresAt();
        return new CertificationResponse(certification.getName(), certification.getIssuer(), certification.getIssuedAt(),
                expiresAt, certification.getCredentialUrl(),
                expiresAt != null && expiresAt.isBefore(LocalDate.now(ZoneOffset.UTC)));
    }
}
