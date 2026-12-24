package com.smartrecruit.user.dto;

import com.smartrecruit.user.model.Portfolio;
import com.smartrecruit.user.model.Portfolio.Section;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

import java.util.List;

/** Body and answer of {@code /users/candidates/me/portfolio} (BE-USER-07). */
public record PortfolioDto(
        @NotNull(message = "L'identifiant est obligatoire")
        @Pattern(regexp = "[a-z0-9]+(-[a-z0-9]+)*", message = "Lettres minuscules sans accent, chiffres et tirets seulement")
        @Size(min = 3, max = 40, message = "De 3 à 40 caractères")
        String slug,
        boolean published,
        @Pattern(regexp = HTTPS, message = NOT_HTTPS) @Size(max = 300) String githubUrl,
        @Pattern(regexp = HTTPS, message = NOT_HTTPS) @Size(max = 300) String linkedinUrl,
        @Pattern(regexp = HTTPS, message = NOT_HTTPS) @Size(max = 300) String websiteUrl,
        @Size(max = 20, message = "20 projets maximum") List<@NotNull @Valid ProjectDto> projects,
        @Size(max = 7) List<@NotNull Section> sections) {

    static final String HTTPS = "^$|^https://[^\\s/<>\"'][^\\s<>\"']*$";
    static final String NOT_HTTPS = "L'adresse doit commencer par https://";

    public record ProjectDto(
            @NotBlank(message = "Le titre est obligatoire") @Size(max = 120) String title,
            @Size(max = 1000) String description,
            @Pattern(regexp = HTTPS, message = NOT_HTTPS) @Size(max = 300) String url,
            @Size(max = 15, message = "15 technologies maximum") List<@NotBlank @Size(max = 50) String> technologies) {
    }

    public static PortfolioDto from(Portfolio p) {
        return new PortfolioDto(p.getSlug(), p.isPublished(), p.getGithubUrl(), p.getLinkedinUrl(), p.getWebsiteUrl(),
                p.getProjects() == null ? List.of() : p.getProjects().stream()
                        .map(x -> new ProjectDto(x.title(), x.description(), x.url(), x.technologies())).toList(),
                p.getSections() == null ? List.of() : p.getSections());
    }
}
