package com.smartrecruit.user.model;

import jakarta.persistence.CollectionTable;
import jakarta.persistence.Column;
import jakarta.persistence.ElementCollection;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.OrderColumn;
import jakarta.persistence.PrePersist;
import jakarta.persistence.PreUpdate;
import jakarta.persistence.Table;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;
import org.hibernate.annotations.BatchSize;

import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

/**
 * Field-for-field match of the {@code CandidateProfile} entity in
 * {@code DATA_MODEL.md} (§3.2). {@code id} equals the {@code accountId} from
 * auth-service (1:1 relationship) — never generate a separate id here.
 */
@Entity
@Table(name = "candidate_profiles")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class CandidateProfile {

    @Id
    private UUID id;

    @Column(nullable = false)
    private String firstName;

    @Column(nullable = false)
    private String lastName;

    /** Email de contact du candidat, visible par les recruteurs (BE-USER-01). */
    @Column(nullable = false)
    private String email;

    private String phone;

    /** Ville, utilisée pour le filtre de recherche d'offres (cf. DATA_MODEL.md §3.2). */
    private String location;

    // ───── Header of the profile (BE-USER-09) ─────

    /** Professional title, e.g. "Développeuse backend Java". */
    @Column(length = 120)
    private String headline;

    @Column(length = 2000)
    private String about;

    /** Changes with the photo ({@link CandidatePhoto}); null without photo. */
    private UUID photoVersion;

    @ElementCollection
    @CollectionTable(name = "candidate_skills", joinColumns = @JoinColumn(name = "candidate_id"))
    @OrderColumn(name = "position")
    @BatchSize(size = 50)
    @Builder.Default
    private List<CandidateSkill> skills = new ArrayList<>();

    @ElementCollection
    @CollectionTable(name = "candidate_experiences", joinColumns = @JoinColumn(name = "candidate_id"))
    @OrderColumn(name = "position")
    @Builder.Default
    private List<Experience> experiences = new ArrayList<>();

    @ElementCollection
    @CollectionTable(name = "candidate_education", joinColumns = @JoinColumn(name = "candidate_id"))
    @OrderColumn(name = "position")
    @Builder.Default
    private List<Education> education = new ArrayList<>();

    @ElementCollection
    @CollectionTable(name = "candidate_languages", joinColumns = @JoinColumn(name = "candidate_id"))
    @OrderColumn(name = "position")
    @Builder.Default
    private List<CandidateLanguage> languages = new ArrayList<>();

    /** BE-USER-12. */
    @ElementCollection
    @CollectionTable(name = "candidate_certifications", joinColumns = @JoinColumn(name = "candidate_id"))
    @OrderColumn(name = "position")
    @Builder.Default
    private List<Certification> certifications = new ArrayList<>();

    /** BE-USER-14: 10 at most, like the interests. */
    @ElementCollection
    @CollectionTable(name = "candidate_soft_skills", joinColumns = @JoinColumn(name = "candidate_id"))
    @OrderColumn(name = "position")
    @Column(name = "soft_skill", length = 50)
    @Builder.Default
    private List<String> softSkills = new ArrayList<>();

    @ElementCollection
    @CollectionTable(name = "candidate_interests", joinColumns = @JoinColumn(name = "candidate_id"))
    @OrderColumn(name = "position")
    @Column(name = "interest", length = 50)
    @Builder.Default
    private List<String> interests = new ArrayList<>();

    /** Référence au fichier stocké (chiffré, cf. BE-SEC-01) — jamais l'URL brute du stockage. */
    private String cvUrl;

    /** Clé interne du fichier dans {@code CvStorage} — jamais exposée dans l'API. */
    private String cvStorageKey;

    /** Horodatage de la dernière analyse IA réussie (AI-CV-02). */
    private Instant cvParsedAt;

    /** Null only on rows created before BE-CV-02: read it through {@link #analysisStatus()}. */
    @Enumerated(EnumType.STRING)
    private CvAnalysisStatus cvAnalysisStatus;

    /** Why the file itself could not be read (AI-CV-05); null when the analysis failed for another reason. */
    private String cvAnalysisError;

    // ───── Job preferences and availability (BE-USER-13): nullable / empty for older rows ─────

    /** Job titles the candidate is looking for. */
    @ElementCollection
    @CollectionTable(name = "candidate_target_titles", joinColumns = @JoinColumn(name = "candidate_id"))
    @OrderColumn(name = "position")
    @Column(name = "title")
    @BatchSize(size = 50)
    @Builder.Default
    private List<String> targetTitles = new ArrayList<>();

    @ElementCollection
    @CollectionTable(name = "candidate_contract_types", joinColumns = @JoinColumn(name = "candidate_id"))
    @OrderColumn(name = "position")
    @Enumerated(EnumType.STRING)
    @Column(name = "contract_type")
    @Builder.Default
    private List<ContractType> contractTypes = new ArrayList<>();

    /** Expected gross monthly salary in TND, the unit of job offers' salaryMin/salaryMax. */
    private Integer expectedSalary;

    /** Accepted work modes (on site, hybrid, remote). */
    @ElementCollection
    @CollectionTable(name = "candidate_work_modes", joinColumns = @JoinColumn(name = "candidate_id"))
    @OrderColumn(name = "position")
    @Enumerated(EnumType.STRING)
    @Column(name = "work_mode")
    @Builder.Default
    private List<WorkMode> workModes = new ArrayList<>();

    /** Cities where the candidate would like to work. */
    @ElementCollection
    @CollectionTable(name = "candidate_preferred_locations", joinColumns = @JoinColumn(name = "candidate_id"))
    @OrderColumn(name = "position")
    @Column(name = "location")
    @Builder.Default
    private List<String> preferredLocations = new ArrayList<>();

    private Boolean willingToRelocate;

    @Enumerated(EnumType.STRING)
    private Availability availability;

    private LocalDate availableFrom;

    private Integer noticePeriodWeeks;

    // ───── What recruiters see (BE-USER-15): null = visible ─────

    private Boolean phoneVisible;

    private Boolean locationVisible;

    private Boolean expectedSalaryVisible;

    /** Listed in the talent search (BE-USER-06): opt-in, so null = not listed. */
    private Boolean searchable;

    private Instant createdAt;

    private Instant updatedAt;

    @PrePersist
    void onCreate() {
        Instant now = Instant.now();
        createdAt = now;
        updatedAt = now;
    }

    @PreUpdate
    void onUpdate() {
        updatedAt = Instant.now();
    }

    /** Analysis state; profiles saved before BE-CV-02 have none stored and get it derived from the CV fields. */
    public CvAnalysisStatus analysisStatus() {
        if (cvAnalysisStatus != null) {
            return cvAnalysisStatus;
        }
        if (cvStorageKey == null) {
            return CvAnalysisStatus.NONE;
        }
        return cvParsedAt != null ? CvAnalysisStatus.DONE : CvAnalysisStatus.FAILED;
    }

    /** Replaces the content of a persistent collection in place (keeps Hibernate's collection wrapper). */
    public static <T> void replace(List<T> target, List<T> values) {
        target.clear();
        if (values != null) {
            target.addAll(values);
        }
    }
}
