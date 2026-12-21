package com.smartrecruit.user.model;

import jakarta.persistence.Column;
import jakarta.persistence.Embeddable;

/** Words of an employee shown on the company page (BE-COMP-15). */
@Embeddable
public record CompanyTestimonial(
        @Column(name = "author_name", nullable = false, length = 100) String name,
        @Column(name = "job_title", nullable = false, length = 100) String jobTitle,
        @Column(name = "content", nullable = false, length = 600) String text) {
}
