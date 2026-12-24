package com.smartrecruit.job.model;

import jakarta.persistence.CollectionTable;
import jakarta.persistence.Column;
import jakarta.persistence.ElementCollection;
import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.Id;
import jakarta.persistence.Index;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.Table;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;
import org.hibernate.annotations.BatchSize;

import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.UUID;

/** Search saved by a candidate, who is notified of the new offers matching it (BE-JOB-07). */
@Entity
@Table(name = "job_alerts", indexes = @Index(name = "idx_job_alert_candidate", columnList = "candidateId"))
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class JobAlert {

    @Id
    private UUID id;

    private UUID candidateId;

    @Column(length = 100)
    private String name;

    @Column(length = 100)
    private String keyword;

    @Column(length = 100)
    private String location;

    /** The offer needs at least one of them, like the search. */
    @ElementCollection(fetch = FetchType.EAGER)
    @BatchSize(size = 50)
    @CollectionTable(name = "job_alert_skills", joinColumns = @JoinColumn(name = "alert_id"))
    @Column(name = "skill", length = 100)
    @Builder.Default
    private List<String> skills = new ArrayList<>();

    /** Names of {@link ContractType} and {@link ExperienceLevel}, as text: see {@link Job#getCategory()}. */
    @Column(length = 30)
    private String contractType;

    @Column(length = 30)
    private String experienceLevel;

    private Instant createdAt;

    /** Same rules as the offer search (BE-JOB-04): "contains", ignoring case, and one skill is enough. */
    public boolean matches(Job job) {
        return (keyword == null || contains(job.getTitle(), keyword) || contains(job.getDescription(), keyword))
                && (location == null || contains(job.getLocation(), location))
                && (contractType == null || job.getContractType() != null && contractType.equals(job.getContractType().name()))
                && (experienceLevel == null || job.getExperienceLevel() != null && experienceLevel.equals(job.getExperienceLevel().name()))
                && (skills.isEmpty() || job.getRequiredSkills().stream()
                .anyMatch(required -> skills.stream().anyMatch(skill -> skill.equalsIgnoreCase(required.getName()))));
    }

    private static boolean contains(String text, String part) {
        return text != null && text.toLowerCase(Locale.ROOT).contains(part.toLowerCase(Locale.ROOT));
    }
}
