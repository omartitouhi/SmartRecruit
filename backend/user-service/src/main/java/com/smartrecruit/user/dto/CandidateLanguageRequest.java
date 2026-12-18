package com.smartrecruit.user.dto;

import com.fasterxml.jackson.annotation.JsonCreator;
import com.smartrecruit.user.model.CandidateLanguage;
import com.smartrecruit.user.model.LanguageLevel;
import com.smartrecruit.user.security.HtmlSanitizer;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import lombok.AllArgsConstructor;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

/**
 * One element of {@code languages} in a profile body (BE-USER-11): {@code {"language": "Anglais", "level": "B2"}},
 * level optional, one of A1..C2 or NATIVE (anything else → 400). A plain string, the format sent before
 * BE-USER-11, is still accepted: the level stays empty.
 */
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
public class CandidateLanguageRequest {

    @NotBlank(message = "Une langue ne peut pas être vide")
    @Size(max = 50, message = "Une langue ne doit pas dépasser 50 caractères")
    private String language;

    @Pattern(regexp = "A1|A2|B1|B2|C1|C2|NATIVE", message = "Niveau inconnu : A1, A2, B1, B2, C1, C2 ou NATIVE")
    private String level;

    /** Old format: the language alone; Jackson skips the sanitizing deserializer here (BE-SEC-03). */
    @JsonCreator(mode = JsonCreator.Mode.DELEGATING)
    public static CandidateLanguageRequest fromName(String language) {
        return new CandidateLanguageRequest(language == null ? null : HtmlSanitizer.toPlainText(language), null);
    }

    public CandidateLanguage toEntity() {
        return new CandidateLanguage(language.trim(), level == null ? null : LanguageLevel.valueOf(level));
    }
}
