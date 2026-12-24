package com.smartrecruit.job.dto;

import com.smartrecruit.job.model.ContractType;
import com.smartrecruit.job.model.EducationLevel;
import com.smartrecruit.job.model.ExperienceLevel;
import com.smartrecruit.job.model.JobCategory;
import com.smartrecruit.job.model.JobSections;
import com.smartrecruit.job.model.WorkMode;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

/**
 * Payload of {@code POST /api/v1/jobs} (BE-JOB-01). The company is the recruiter's, resolved
 * server-side, and the offer is always published: neither {@code companyId} nor {@code status}
 * is read from the client.
 * <p>
 * EXT-JOB-01 adds optional fields: {@code workMode} (default ON_SITE), a salary range, a deadline
 * (today or later, checked by the service with its clock) and {@code positions} (default 1).
 * <p>
 * BE-JOB-17: the text comes as {@code missions} (mandatory), {@code profile} and {@code offer}; the
 * stored {@code description} is their concatenation. BE-JOB-18: skills are {@link JobSkillRequest}s,
 * at least one of them mandatory (checked by the service).
 */
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class JobCreateRequest {

    @NotBlank(message = "Le titre est obligatoire")
    @Size(max = 255, message = "Le titre ne doit pas dépasser 255 caractères")
    private String title;

    /** Before BE-JOB-17 the whole text of the offer; still accepted and read as the missions when those are absent. */
    @Size(max = 20000, message = "La description ne doit pas dépasser 20000 caractères")
    private String description;

    /** BE-JOB-17, mandatory: validated through {@link #getMissions()}, which falls back on the description. */
    private String missions;

    @Size(max = 20000, message = "Le profil recherché ne doit pas dépasser 20000 caractères")
    private String profile;

    @Size(max = 20000, message = "La section « Ce que nous offrons » ne doit pas dépasser 20000 caractères")
    private String offer;

    @NotNull(message = "Les compétences requises sont obligatoires")
    @Size(min = 1, max = 50, message = "Entre 1 et 50 compétences requises")
    private List<@NotNull(message = "Une compétence ne peut pas être vide") @Valid JobSkillRequest> requiredSkills;

    @NotNull(message = "Le niveau d'expérience est obligatoire")
    private ExperienceLevel experienceLevel;

    @NotNull(message = "Le type de contrat est obligatoire")
    private ContractType contractType;

    /** Mandatory without a {@code siteId}: validated through {@link #getLocation()}. */
    private String location;

    /** BE-COMP-13, optional: site of the recruiter's company, whose address becomes the location. */
    private UUID siteId;

    private WorkMode workMode;

    @Min(value = 0, message = "Le salaire minimum doit être positif")
    @Max(value = 1_000_000, message = "Le salaire minimum ne doit pas dépasser 1 000 000")
    private Integer salaryMin;

    @Min(value = 0, message = "Le salaire maximum doit être positif")
    @Max(value = 1_000_000, message = "Le salaire maximum ne doit pas dépasser 1 000 000")
    private Integer salaryMax;

    private LocalDate applicationDeadline;

    @Min(value = 1, message = "Il faut au moins un poste")
    @Max(value = 100, message = "100 postes au plus")
    private Integer positions;

    /** BE-JOB-19: languages with their minimum level, optional. */
    @Size(max = 10, message = "10 langues requises au plus")
    private List<@NotNull(message = "Une langue ne peut pas être vide") @Valid JobLanguageRequest> requiredLanguages;

    /** BE-JOB-19: minimum education, optional. */
    private EducationLevel minEducation;

    /** BE-JOB-20: expected start of the contract, optional. */
    private LocalDate startDate;

    /** BE-JOB-20: only for a CDD, STAGE or ALTERNANCE (checked by the service). */
    @Min(value = 1, message = "La durée doit être comprise entre 1 et 60 mois")
    @Max(value = 60, message = "La durée doit être comprise entre 1 et 60 mois")
    private Integer durationMonths;

    /** BE-JOB-21: steps of the recruitment process, in order, optional. */
    @Size(max = 6, message = "6 étapes de recrutement au plus")
    private List<@NotNull(message = "Une étape ne peut pas être vide") @Valid RecruitmentStepRequest> recruitmentSteps;

    /** BE-JOB-22, optional. */
    private JobCategory category;

    /** BE-JOB-22, optional: validated through {@link #getTags()}, which cleans the list. */
    private List<String> tags;

    /**
     * BE-JOB-23, optional: the offer's own benefits, empty = those of the company apply. Validated through
     * {@link #getBenefits()}, which cleans the list.
     */
    private List<String> benefits;

    /** BE-APP-09, optional: hide the identity of the candidates until the interview. */
    private Boolean anonymous;

    /** BE-JOB-09, optional. */
    @Size(max = 5, message = "5 questions de présélection au plus")
    private List<@NotNull(message = "Une question ne peut pas être vide") @Valid ScreeningQuestionRequest> screeningQuestions;

    /** BE-JOB-16, optional: a member of the company, the author of the offer by default. */
    private UUID contactRecruiterId;

    /** BE-JOB-14, optional: a date to come keeps the offer in DRAFT until then. */
    private Instant publishAt;

    /** The missions, or the description sent by a client predating BE-JOB-17. */
    @NotBlank(message = "Les missions sont obligatoires")
    @Size(min = 20, max = 20000, message = "Les missions doivent contenir entre 20 et 20000 caractères")
    public String getMissions() {
        return missions != null ? missions : description;
    }

    /** With a site the service replaces the location by its address, so there is nothing to require here. */
    @NotBlank(message = "La localisation est obligatoire")
    @Size(max = 255, message = "La localisation ne doit pas dépasser 255 caractères")
    public String getLocation() {
        return siteId == null ? location : "Adresse du site";
    }

    /** Trimmed, unique ignoring case. */
    @Size(max = 5, message = "5 mots-clés au plus")
    public List<@NotBlank(message = "Un mot-clé ne peut pas être vide")
            @Size(max = 30, message = "Un mot-clé ne doit pas dépasser 30 caractères") String> getTags() {
        return Labels.clean(tags);
    }

    /** Trimmed, unique ignoring case. */
    @Size(max = 20, message = "20 avantages au plus")
    public List<@NotBlank(message = "Un avantage ne peut pas être vide")
            @Size(max = 60, message = "Un avantage ne doit pas dépasser 60 caractères") String> getBenefits() {
        return Labels.clean(benefits);
    }

    public JobSections sections() {
        return new JobSections(getMissions(), profile, offer);
    }
}
