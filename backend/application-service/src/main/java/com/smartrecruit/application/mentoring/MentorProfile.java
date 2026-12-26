package com.smartrecruit.application.mentoring;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

/** A recruiter who gives some of their time to candidates (BE-MENT-01). */
@Entity
@Table(name = "mentor_profiles")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class MentorProfile {

    /** Account of the recruiter. */
    @Id
    private UUID userId;

    /** Name and company, copied each time the profile is saved, to list the mentors without asking user-service. */
    @Column(nullable = false, length = 255)
    private String name;

    @Column(nullable = false)
    private UUID companyId;

    @Column(length = 255)
    private String companyName;

    @Column(nullable = false, length = 120)
    private String headline;

    @Column(nullable = false, length = 2000)
    private String bio;

    @JdbcTypeCode(SqlTypes.JSON)
    private List<String> topics;

    /** Off: no new booking, the sessions already booked are held. */
    private boolean active;

    @Column(nullable = false)
    private Instant createdAt;
}
