package com.smartrecruit.job.dto;

import com.smartrecruit.job.model.ContractType;
import com.smartrecruit.job.model.EducationLevel;
import com.smartrecruit.job.model.ExperienceLevel;
import com.smartrecruit.job.model.JobCategory;
import com.smartrecruit.job.model.WorkMode;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.Set;
import java.util.UUID;

/**
 * Values of a {@code PATCH /api/v1/jobs/{id}} body (BE-JOB-02), JSON Merge Patch semantics: a
 * {@code null} here means "absent" or "sent as null", {@link #presentFields} tells them apart.
 * Absent fields keep their value; every field of an offer is mandatory, so sending one as
 * {@code null} is rejected; lists are replaced as a whole. Same limits as {@link JobCreateRequest}.
 * EXT-JOB-01: the salary bounds and the deadline are optional and may be removed with {@code null}
 * ({@link #NULLABLE_FIELDS}); {@code workMode} and {@code positions} may not.
 * BE-JOB-17: {@code missions}, {@code profile} and {@code offer} (the last two removable with
 * {@code null}); a {@code description} sent without {@code missions} replaces the missions.
 * BE-JOB-18: skills are {@link JobSkillRequest}s.
 * BE-COMP-13: a {@code siteId} replaces the location by the address of the site; {@code null} forgets the site.
 * BE-JOB-19: the fields added to enrich the offer are all optional; {@code null} empties a list.
 */
public record JobPatchRequest(
        @Pattern(regexp = ".*\\S.*", message = "Le titre est obligatoire")
        @Size(max = 255, message = "Le titre ne doit pas dépasser 255 caractères")
        String title,

        @Pattern(regexp = "(?s).*\\S.*", message = "La description est obligatoire")
        @Size(min = 20, max = 20000, message = "La description doit contenir entre 20 et 20000 caractères")
        String description,

        @Pattern(regexp = "(?s).*\\S.*", message = "Les missions sont obligatoires")
        @Size(min = 20, max = 20000, message = "Les missions doivent contenir entre 20 et 20000 caractères")
        String missions,

        @Size(max = 20000, message = "Le profil recherché ne doit pas dépasser 20000 caractères")
        String profile,

        @Size(max = 20000, message = "La section « Ce que nous offrons » ne doit pas dépasser 20000 caractères")
        String offer,

        @Size(min = 1, max = 50, message = "Entre 1 et 50 compétences requises")
        List<@NotNull(message = "Une compétence ne peut pas être vide") @Valid JobSkillRequest> requiredSkills,

        ExperienceLevel experienceLevel,

        ContractType contractType,

        @Pattern(regexp = ".*\\S.*", message = "La localisation est obligatoire")
        @Size(max = 255, message = "La localisation ne doit pas dépasser 255 caractères")
        String location,

        UUID siteId,

        WorkMode workMode,

        @Min(value = 0, message = "Le salaire minimum doit être positif")
        @Max(value = 1_000_000, message = "Le salaire minimum ne doit pas dépasser 1 000 000")
        Integer salaryMin,

        @Min(value = 0, message = "Le salaire maximum doit être positif")
        @Max(value = 1_000_000, message = "Le salaire maximum ne doit pas dépasser 1 000 000")
        Integer salaryMax,

        LocalDate applicationDeadline,

        @Min(value = 1, message = "Il faut au moins un poste")
        @Max(value = 100, message = "100 postes au plus")
        Integer positions,

        @Size(max = 10, message = "10 langues requises au plus")
        List<@NotNull(message = "Une langue ne peut pas être vide") @Valid JobLanguageRequest> requiredLanguages,

        EducationLevel minEducation,

        LocalDate startDate,

        @Min(value = 1, message = "La durée doit être comprise entre 1 et 60 mois")
        @Max(value = 60, message = "La durée doit être comprise entre 1 et 60 mois")
        Integer durationMonths,

        @Size(max = 6, message = "6 étapes de recrutement au plus")
        List<@NotNull(message = "Une étape ne peut pas être vide") @Valid RecruitmentStepRequest> recruitmentSteps,

        JobCategory category,

        @Size(max = 5, message = "5 mots-clés au plus")
        List<@NotBlank(message = "Un mot-clé ne peut pas être vide")
                @Size(max = 30, message = "Un mot-clé ne doit pas dépasser 30 caractères") String> tags,

        @Size(max = 20, message = "20 avantages au plus")
        List<@NotBlank(message = "Un avantage ne peut pas être vide")
                @Size(max = 60, message = "Un avantage ne doit pas dépasser 60 caractères") String> benefits,

        Boolean anonymous,

        @Size(max = 5, message = "5 questions de présélection au plus")
        List<@NotNull(message = "Une question ne peut pas être vide") @Valid ScreeningQuestionRequest> screeningQuestions,

        UUID contactRecruiterId,

        Instant publishAt,

        Set<String> presentFields
) {

    public JobPatchRequest {
        tags = Labels.clean(tags);
        benefits = Labels.clean(benefits);
    }

    public static final Set<String> FIELDS = Set.of("title", "description", "missions", "profile", "offer",
            "requiredSkills", "experienceLevel", "contractType", "location", "siteId", "workMode", "salaryMin", "salaryMax",
            "applicationDeadline", "positions", "requiredLanguages", "minEducation",
            "startDate", "durationMonths", "recruitmentSteps", "category", "tags", "benefits", "anonymous",
            "screeningQuestions", "contactRecruiterId", "publishAt");

    /** Optional fields of an offer: sending them as {@code null} removes the value (EXT-JOB-01, BE-JOB-17). */
    public static final Set<String> NULLABLE_FIELDS = Set.of("siteId", "salaryMin", "salaryMax", "applicationDeadline",
            "profile", "offer", "requiredLanguages", "minEducation", "startDate", "durationMonths",
            "recruitmentSteps", "category", "tags", "benefits", "screeningQuestions", "publishAt", "contactRecruiterId");

    public boolean has(String field) {
        return presentFields.contains(field);
    }

    /** True when the body changes the text of the offer, in sections or as the legacy description. */
    public boolean hasText() {
        return has("missions") || has("profile") || has("offer") || has("description");
    }

    public JobPatchRequest withPresentFields(Set<String> fields) {
        return new JobPatchRequest(title, description, missions, profile, offer, requiredSkills, experienceLevel,
                contractType, location, siteId,
                workMode, salaryMin, salaryMax, applicationDeadline, positions,
                requiredLanguages, minEducation, startDate, durationMonths, recruitmentSteps,
                category, tags, benefits, anonymous, screeningQuestions, contactRecruiterId, publishAt, Set.copyOf(fields));
    }
}
