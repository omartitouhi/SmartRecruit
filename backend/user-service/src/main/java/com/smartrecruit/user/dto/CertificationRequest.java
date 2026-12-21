package com.smartrecruit.user.dto;

import com.smartrecruit.user.model.Certification;
import com.smartrecruit.user.security.RawText;
import jakarta.validation.constraints.AssertTrue;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

import java.time.LocalDate;

/** One element of {@code certifications} in a profile body (BE-USER-12); dates are {@code YYYY-MM-DD}. */
public record CertificationRequest(
        @NotBlank(message = "Le nom de la certification est obligatoire")
        @Size(max = 150, message = "Le nom ne doit pas dépasser 150 caractères")
        String name,

        @NotBlank(message = "L'organisme est obligatoire")
        @Size(max = 150, message = "L'organisme ne doit pas dépasser 150 caractères")
        String issuer,

        @NotNull(message = "La date d'obtention est obligatoire (format YYYY-MM-DD)")
        LocalDate issuedAt,

        LocalDate expiresAt,

        // Raw: decoding entities would break a query string ("&reg=" → "®="); the pattern refuses any markup.
        @RawText
        @Pattern(regexp = "^$|^https://[^\\s/<>\"'][^\\s<>\"']*$", message = "Le lien de vérification doit commencer par https://")
        @Size(max = 500, message = "Le lien ne doit pas dépasser 500 caractères")
        String credentialUrl
) {

    @AssertTrue(message = "La date d'expiration doit être postérieure ou égale à la date d'obtention")
    public boolean isExpiryAfterIssue() {
        return issuedAt == null || expiresAt == null || !expiresAt.isBefore(issuedAt);
    }

    public Certification toEntity() {
        return new Certification(name.trim(), issuer.trim(), issuedAt, expiresAt,
                credentialUrl == null || credentialUrl.isEmpty() ? null : credentialUrl);
    }
}
