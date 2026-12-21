package com.smartrecruit.user.dto;

import jakarta.validation.Valid;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

import java.util.List;

/**
 * Body of {@code PUT /api/v1/users/candidates/me} (BE-USER-01): full profile, replaces the stored one.
 * {@code cvUrl} / {@code cvParsedAt} are managed by the CV upload and AI analysis, not by this request.
 */
public record CandidateProfileRequest(
        @NotBlank(message = "Le prénom est obligatoire")
        @Size(max = 100, message = "Le prénom ne doit pas dépasser 100 caractères")
        String firstName,

        @NotBlank(message = "Le nom est obligatoire")
        @Size(max = 100, message = "Le nom ne doit pas dépasser 100 caractères")
        String lastName,

        @NotBlank(message = "L'email est obligatoire")
        @Email(message = "L'email n'est pas valide")
        @Size(max = 255, message = "L'email ne doit pas dépasser 255 caractères")
        String email,

        @Pattern(regexp = "^\\+?[0-9 .()-]{6,20}$", message = "Le numéro de téléphone n'est pas valide")
        String phone,

        @Size(max = 100, message = "La ville ne doit pas dépasser 100 caractères")
        String location,

        @Size(max = 100, message = "100 compétences maximum")
        List<@NotNull(message = "Une compétence ne peut pas être vide") @Valid CandidateSkillRequest> skills,

        @Size(max = 50, message = "50 expériences maximum")
        List<@Valid ExperienceRequest> experiences,

        @Size(max = 30, message = "30 formations maximum")
        List<@Valid EducationRequest> education,

        @Size(max = 30, message = "30 langues maximum")
        List<@NotNull(message = "Une langue ne peut pas être vide") @Valid CandidateLanguageRequest> languages,

        @Size(max = 120, message = "Le titre ne doit pas dépasser 120 caractères")
        String headline,

        @Size(max = 2000, message = "La présentation ne doit pas dépasser 2000 caractères")
        String about,

        @Size(max = 30, message = "30 certifications maximum")
        List<@NotNull(message = "Certification vide") @Valid CertificationRequest> certifications,

        @Size(max = 10, message = "10 soft skills maximum")
        List<@NotBlank(message = "Une soft skill ne peut pas être vide")
        @Size(max = 50, message = "Une soft skill ne doit pas dépasser 50 caractères") String> softSkills,

        @Size(max = 10, message = "10 centres d'intérêt maximum")
        List<@NotBlank(message = "Un centre d'intérêt ne peut pas être vide")
        @Size(max = 50, message = "Un centre d'intérêt ne doit pas dépasser 50 caractères") String> interests
) {
}
