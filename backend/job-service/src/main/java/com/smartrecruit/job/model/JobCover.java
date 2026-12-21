package com.smartrecruit.job.model;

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
 * Cover image of an offer (BE-JOB-23), in its own table and never mapped from {@link Job}: reading or
 * listing offers does not load the bytes, {@link Job#getCoverVersion()} is enough to build the URL.
 */
@Entity
@Table(name = "job_covers")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
public class JobCover {

    public static final int MAX_SIZE = 2 * 1024 * 1024;

    @Id
    private UUID jobId;

    /** Found from the content itself, never the type announced by the client. */
    @Column(length = 20, nullable = false)
    private String contentType;

    /**
     * Not a {@code @Lob}, which PostgreSQL would store as a large object: a plain {@code bytea}. The type is
     * explicit because the default length of a {@code byte[]} is 255 on H2 (tests), where bytea stops at 1 MB.
     */
    @Column(columnDefinition = "bytea", nullable = false)
    private byte[] content;
}
