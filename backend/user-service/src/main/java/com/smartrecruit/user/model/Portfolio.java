package com.smartrecruit.user.model;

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

/** Shareable page of a candidate (BE-USER-07); the id is the one of the profile. */
@Entity
@Table(name = "candidate_portfolios")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class Portfolio {

    /** Parts of the profile a candidate may show. Neither email nor phone is one of them. */
    public enum Section { LOCATION, ABOUT, SKILLS, EXPERIENCES, EDUCATION, LANGUAGES, CERTIFICATIONS }

    public record Project(String title, String description, String url, List<String> technologies) {
    }

    @Id
    private UUID id;

    @Column(nullable = false, unique = true, length = 40)
    private String slug;

    /** false: the public link answers 404. */
    private boolean published;

    @Column(length = 300)
    private String githubUrl;

    @Column(length = 300)
    private String linkedinUrl;

    @Column(length = 300)
    private String websiteUrl;

    @JdbcTypeCode(SqlTypes.JSON)
    private List<Project> projects;

    @JdbcTypeCode(SqlTypes.JSON)
    private List<Section> sections;

    private Instant updatedAt;
}
