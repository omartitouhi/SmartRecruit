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
 * Bytes of a photo of the company page (BE-COMP-15), in their own table: {@link Company#getPhotoIds()}
 * keeps the order, so reading a company never loads the images. A photo is immutable once stored.
 */
@Entity
@Table(name = "company_photos")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
public class CompanyPhoto {

    public static final int MAX_SIZE = 2 * 1024 * 1024;

    @Id
    private UUID id;

    @Column(nullable = false)
    private UUID companyId;

    /** Found from the content itself, never the type announced by the client. */
    @Column(length = 20, nullable = false)
    private String contentType;

    /** A plain {@code bytea}, not a {@code @Lob} that PostgreSQL would store as a large object. */
    @Column(columnDefinition = "bytea", nullable = false)
    private byte[] content;
}
