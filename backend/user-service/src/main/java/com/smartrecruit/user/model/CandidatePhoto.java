package com.smartrecruit.user.model;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import lombok.AllArgsConstructor;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.util.UUID;

/**
 * Resized JPEG of a candidate's photo (BE-USER-09), in its own table so that reading a profile never
 * loads the image. {@link CandidateProfile#getPhotoVersion()} tells whether there is one.
 */
@Entity
@Table(name = "candidate_photos")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
public class CandidatePhoto {

    /** Biggest file accepted from the candidate; what is stored is much smaller. */
    public static final int MAX_SIZE = 2 * 1024 * 1024;

    @Id
    private UUID candidateId;

    /** A plain {@code bytea}, not a {@code @Lob} that PostgreSQL would store as a large object. */
    @Column(columnDefinition = "bytea", nullable = false)
    private byte[] content;
}
