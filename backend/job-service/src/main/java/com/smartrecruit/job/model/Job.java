package com.smartrecruit.job.model;

import com.smartrecruit.job.search.JobChangeListener;
import jakarta.persistence.CollectionTable;
import jakarta.persistence.Column;
import jakarta.persistence.ElementCollection;
import jakarta.persistence.Entity;
import jakarta.persistence.EntityListeners;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.OrderColumn;
import jakarta.persistence.Table;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

import org.hibernate.annotations.BatchSize;

import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

/**
 * Field-for-field match of the {@code Job} entity in {@code DATA_MODEL.md} (§3.3).
 * {@code companyId} is a logical FK toward {@code Company} in user-service —
 * no JPA relationship crosses the service boundary.
 */
@Entity
@Table(name = "jobs")
@EntityListeners(JobChangeListener.class)
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class Job {

    @Id
    private UUID id;

    private UUID companyId;

    private String title;

    /**
     * A plain varchar rather than a {@code @Lob}: PostgreSQL maps a Hibernate LOB to {@code oid}, on
     * which keyword search ({@code lower(..) like ..}) cannot run. 20000 is the API limit.
     */
    @Column(length = 20000)
    private String description;

    /**
     * BE-JOB-17: the offer written in three sections, {@code description} being their concatenation
     * ({@link JobSections#description()}). All three are null on offers created before: those are read
     * through {@link JobSections#of(Job)}, which exposes the description as the missions.
     */
    @Column(length = 20000)
    private String missions;

    /** "Profil recherché", optional. */
    @Column(length = 20000)
    private String profile;

    /** "Ce que nous offrons", optional. */
    @Column(length = 20000)
    private String offer;

    /** Alimenté manuellement, croisé avec l'extraction IA (AI-JOB-01) ; obligatoire ou souhaitée, pondérée (BE-JOB-18). */
    @ElementCollection
    @BatchSize(size = 50)
    @CollectionTable(name = "job_required_skills", joinColumns = @JoinColumn(name = "job_id"))
    @Builder.Default
    private List<JobSkill> requiredSkills = new ArrayList<>();

    @Enumerated(EnumType.STRING)
    private ExperienceLevel experienceLevel;

    @Enumerated(EnumType.STRING)
    private ContractType contractType;

    private String location;

    /** Site of the company the location was copied from (BE-COMP-13), optional; logical FK toward user-service. */
    private UUID siteId;

    @Enumerated(EnumType.STRING)
    private JobStatus status;

    private Instant publishedAt;

    /** Last change of the offer; also tells downstream caches (match preview) when to recompute. */
    private Instant updatedAt;

    /** Why an admin withdrew the offer (BE-ADMIN-02); set together with {@code moderatedAt}. */
    @Column(length = 500)
    private String moderationReason;

    private Instant moderatedAt;

    /** On site, hybrid or remote (EXT-JOB-01); null on rows created before the field, read as ON_SITE. */
    @Enumerated(EnumType.STRING)
    private WorkMode workMode;

    /** Gross monthly salary range in TND (EXT-JOB-01), both optional. */
    private Integer salaryMin;

    private Integer salaryMax;

    /** Last day (inclusive, UTC) to apply (EXT-JOB-01); the offer is closed automatically afterwards. */
    private LocalDate applicationDeadline;

    /** Number of open positions (EXT-JOB-01); null on rows created before the field, read as 1. */
    private Integer positions;

    /** Languages asked with their minimum level (BE-JOB-19); empty when the offer asks for none. */
    @ElementCollection
    @BatchSize(size = 50)
    @CollectionTable(name = "job_required_languages", joinColumns = @JoinColumn(name = "job_id"))
    @OrderColumn(name = "sort_order")
    @Builder.Default
    private List<JobLanguage> requiredLanguages = new ArrayList<>();

    /** Minimum education (BE-JOB-19); null when none is asked, as on offers created before the field. */
    @Enumerated(EnumType.STRING)
    @Column(length = 10)
    private EducationLevel minEducation;

    /** Expected first day of the contract (BE-JOB-20), optional. */
    private LocalDate startDate;

    /** Length of the contract, 1 to 60 months (BE-JOB-20): only for {@link ContractType#isFixedTerm()} contracts. */
    private Integer durationMonths;

    /** Recruitment process shown to candidates (BE-JOB-21), in order; empty when not described. */
    @ElementCollection
    @BatchSize(size = 50)
    @CollectionTable(name = "job_recruitment_steps", joinColumns = @JoinColumn(name = "job_id"))
    @OrderColumn(name = "sort_order")
    @Builder.Default
    private List<RecruitmentStep> recruitmentSteps = new ArrayList<>();

    /**
     * Name of a {@link JobCategory} (BE-JOB-22), null when not given. Kept as text: Hibernate would add a
     * CHECK constraint to an enum column, and ddl-auto=update never extends it when a category is added.
     */
    @Column(length = 30)
    private String category;

    /** Free labels (BE-JOB-22), at most 5, unique ignoring case. */
    @ElementCollection
    @BatchSize(size = 50)
    @CollectionTable(name = "job_tags", joinColumns = @JoinColumn(name = "job_id"))
    @OrderColumn(name = "sort_order")
    @Column(name = "tag", length = 30)
    @Builder.Default
    private List<String> tags = new ArrayList<>();

    /** The offer's own benefits (BE-JOB-23), unique ignoring case; empty = those of the company apply. */
    @ElementCollection
    @BatchSize(size = 50)
    @CollectionTable(name = "job_benefits", joinColumns = @JoinColumn(name = "job_id"))
    @OrderColumn(name = "sort_order")
    @Column(name = "benefit", length = 60)
    @Builder.Default
    private List<String> benefits = new ArrayList<>();

    /** Null without a cover image (BE-JOB-23); otherwise changes with each upload, see {@link JobCover}. */
    private Long coverVersion;

    /** Anonymous hiring (BE-APP-09); null on offers created before the mode, read as false. */
    private Boolean anonymous;

    /** BE-JOB-09: at most 5; null or empty when the offer asks none. */
    @JdbcTypeCode(SqlTypes.JSON)
    private List<ScreeningQuestion> screeningQuestions;

    /** BE-JOB-16: member of the company the candidates can turn to; null on offers created before the field. */
    private UUID contactRecruiterId;

    /** BE-JOB-14: when a DRAFT goes online by itself; null once published or when not scheduled. */
    private Instant publishAt;

    /** BE-JOB-14: the deadline the recruiter was warned about, so that a new deadline gives a new warning. */
    private LocalDate expiryWarnedFor;

    /**
     * BE-JOB-15: set on a DRAFT waiting for the approval of an owner. A column rather than a new {@link JobStatus}:
     * ddl-auto=update would not extend the CHECK constraint of the status.
     */
    private Instant approvalRequestedAt;

    private UUID approvalRequestedBy;

    /** BE-JOB-15: why an owner sent the offer back to DRAFT; cleared by the next request. */
    @Column(length = 500)
    private String approvalRefusal;

    public List<ScreeningQuestion> questions() {
        return screeningQuestions == null ? List.of() : screeningQuestions;
    }

    /** @return true when the deadline exists and {@code today} is after it */
    public boolean isPastDeadline(LocalDate today) {
        return applicationDeadline != null && today.isAfter(applicationDeadline);
    }
}
