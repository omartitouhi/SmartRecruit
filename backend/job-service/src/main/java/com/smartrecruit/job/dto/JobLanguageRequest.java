package com.smartrecruit.job.dto;

import com.smartrecruit.job.model.JobLanguage;
import com.smartrecruit.job.model.LanguageLevel;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;

/**
 * One element of {@code requiredLanguages} in a create or patch body (BE-JOB-19):
 * {@code {"language": "Anglais", "minLevel": "B2"}}. The level is mandatory and kept as text here, so an
 * unknown one is reported in {@code fieldErrors} instead of making the whole body unreadable.
 */
public record JobLanguageRequest(
        @NotBlank(message = "Une langue ne peut pas être vide")
        @Size(max = JobLanguage.NAME_MAX, message = "Une langue ne doit pas dépasser 50 caractères")
        String language,

        @NotNull(message = "Le niveau minimum de la langue est obligatoire")
        @Pattern(regexp = "A1|A2|B1|B2|C1|C2|NATIVE", message = "Niveau inconnu : A1, A2, B1, B2, C1, C2 ou NATIVE")
        String minLevel
) {

    public JobLanguageRequest {
        language = language == null ? null : language.strip();
    }

    /** @return the languages to store, empty for {@code null} */
    public static List<JobLanguage> toLanguages(List<JobLanguageRequest> requests) {
        return requests == null ? List.of() : requests.stream()
                .map(request -> new JobLanguage(request.language(), LanguageLevel.valueOf(request.minLevel())))
                .toList();
    }

    /** True when a language is asked twice, whatever the case: two minimum levels would contradict each other. */
    public static boolean anyDuplicate(List<JobLanguageRequest> requests) {
        Set<String> seen = new HashSet<>();
        return requests != null
                && requests.stream().anyMatch(request -> !seen.add(request.language().toLowerCase(Locale.ROOT)));
    }
}
