package com.smartrecruit.user.dto;

import jakarta.validation.Valid;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

/**
 * Values of a {@code POST /api/v1/users/companies} (BE-COMP-01, name and sector required) or
 * {@code PATCH /api/v1/users/companies/{id}} body (BE-COMP-02), JSON Merge Patch semantics
 * like {@link CandidateProfilePatchRequest}: {@link #presentFields} tells an absent field (kept) from a
 * field sent as {@code null} (cleared; rejected for name and sector). Lists and social links are replaced as a whole
 * (BE-COMP-11 to BE-COMP-16).
 */
public record CompanyPatchRequest(
        @Pattern(regexp = ".*\\S.*", message = "Le nom de l'entreprise est obligatoire")
        @Size(max = 150, message = "Le nom ne doit pas dépasser 150 caractères")
        String name,

        @Pattern(regexp = ".*\\S.*", message = "Le secteur d'activité est obligatoire")
        @Size(max = 100, message = "Le secteur ne doit pas dépasser 100 caractères")
        String sector,

        @Size(max = 5000, message = "La description ne doit pas dépasser 5000 caractères")
        String description,

        @Size(max = 500, message = "L'URL du logo ne doit pas dépasser 500 caractères")
        @Pattern(regexp = "^https?://\\S+$", message = "L'URL du logo doit commencer par http:// ou https://")
        String logoUrl,

        @Size(max = 500, message = "L'URL de la bannière ne doit pas dépasser 500 caractères")
        @Pattern(regexp = "^https?://\\S+$", message = "L'URL de la bannière doit commencer par http:// ou https://")
        String bannerUrl,

        @Size(max = 20, message = "20 avantages au plus")
        List<@NotBlank(message = "Un avantage ne peut pas être vide")
                @Size(max = 60, message = "Un avantage ne doit pas dépasser 60 caractères") String> benefits,

        @Size(max = 150, message = "Le slogan ne doit pas dépasser 150 caractères")
        String tagline,

        @Pattern(regexp = "^#[0-9a-fA-F]{6}$", message = "La couleur doit être au format hexadécimal, par exemple #1a73e8")
        String brandColor,

        @Pattern(regexp = SIZES, message = "La taille doit être l'une des tranches 1-10, 11-50, 51-200, 201-1000 ou 1000+")
        String size,

        @Min(value = 1800, message = "L'année de création doit être comprise entre 1800 et l'année en cours")
        Integer foundedYear,

        @Size(max = 300, message = "L'adresse du site ne doit pas dépasser 300 caractères")
        @Pattern(regexp = HTTPS, message = "L'adresse du site doit commencer par https://")
        String website,

        Map<String, String> socialLinks,

        @Size(max = 300, message = "L'adresse de la vidéo ne doit pas dépasser 300 caractères")
        @Pattern(regexp = VIDEO, message = "La vidéo doit être une adresse YouTube ou Vimeo")
        String videoUrl,

        @Size(max = 10, message = "10 valeurs au plus")
        List<@NotBlank(message = "Une valeur ne peut pas être vide")
                @Size(max = 100, message = "Une valeur ne doit pas dépasser 100 caractères") String> values,

        @Size(max = 10, message = "10 témoignages au plus")
        List<@NotNull(message = "Un témoignage ne peut pas être vide") @Valid TestimonialRequest> testimonials,

        @Size(max = 30, message = "30 technologies au plus")
        List<@NotBlank(message = "Une technologie ne peut pas être vide")
                @Size(max = 60, message = "Une technologie ne doit pas dépasser 60 caractères") String> technologies,

        /** BE-JOB-15, reserved to the owners. */
        Boolean jobApprovalRequired,

        /** BE-COMP-17 */
        @Pattern(regexp = SLUG, message = "L'adresse doit contenir entre 3 et 40 caractères : lettres minuscules, chiffres et tirets")
        String slug,

        Set<String> presentFields
) {

    /** Head count ranges (BE-COMP-12). */
    public static final String SIZES = "^(1-10|11-50|51-200|201-1000|1000\\+)$";
    public static final String HTTPS = "^https://[^\\s/]\\S*$";
    /** Pages the frontend can embed (BE-COMP-15): YouTube watch, short, embed and youtu.be links, Vimeo videos. */
    public static final String VIDEO = "^https://(((www\\.|m\\.)?youtube\\.com/(watch\\?(\\S*&)?v=|embed/|shorts/)|youtu\\.be/)"
            + "[\\w-]{11}([?&#/]\\S*)?|(www\\.)?vimeo\\.com/\\d+([?#/]\\S*)?|player\\.vimeo\\.com/video/\\d+([?#/]\\S*)?)$";
    public static final String SLUG = "^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$";
    /** Networks a company can link to (BE-COMP-12). */
    public static final Set<String> NETWORKS = Set.of("linkedin", "facebook", "instagram", "x", "youtube", "github");

    public CompanyPatchRequest {
        benefits = Labels.clean(benefits);
        values = Labels.clean(values);
        technologies = Labels.clean(technologies);
        brandColor = brandColor == null ? null : brandColor.strip().toLowerCase(Locale.ROOT);
    }

    /** Fields that may not be removed from a company. */
    public static final Set<String> MANDATORY_FIELDS = Set.of("name", "sector");

    public boolean has(String field) {
        return presentFields.contains(field);
    }

    public CompanyPatchRequest withPresentFields(Set<String> fields) {
        return new CompanyPatchRequest(name, sector, description, logoUrl, bannerUrl, benefits, tagline, brandColor,
                size, foundedYear, website, socialLinks, videoUrl, values, testimonials, technologies, jobApprovalRequired, slug, Set.copyOf(fields));
    }

    public CompanyPatchRequest withTechnologies(List<String> names) {
        return new CompanyPatchRequest(name, sector, description, logoUrl, bannerUrl, benefits, tagline, brandColor,
                size, foundedYear, website, socialLinks, videoUrl, values, testimonials, names, jobApprovalRequired, slug, presentFields);
    }
}
