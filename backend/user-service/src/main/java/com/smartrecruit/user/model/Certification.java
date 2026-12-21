package com.smartrecruit.user.model;

import jakarta.persistence.Column;
import jakarta.persistence.Embeddable;
import lombok.AllArgsConstructor;
import lombok.EqualsAndHashCode;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.time.LocalDate;

/** A certification of a candidate (BE-USER-12), embedded in {@link CandidateProfile#getCertifications()}. */
@Embeddable
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@EqualsAndHashCode
public class Certification {

    @Column(length = 150)
    private String name;

    @Column(length = 150)
    private String issuer;

    private LocalDate issuedAt;

    /** Last day of validity; null when it never expires. */
    private LocalDate expiresAt;

    /** https page where the certification can be checked. */
    @Column(length = 500)
    private String credentialUrl;
}
