package com.smartrecruit.user.dto;

import com.fasterxml.jackson.annotation.JsonCreator;
import com.smartrecruit.user.model.CandidateSkill;
import com.smartrecruit.user.model.SkillLevel;
import com.smartrecruit.user.security.HtmlSanitizer;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import lombok.AllArgsConstructor;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

/**
 * One element of {@code skills} in a profile body (BE-USER-10):
 * {@code {"name": "Java", "level": "ADVANCED", "years": 4}}, level and years optional. A plain string
 * ({@code "Java"}), the format sent before BE-USER-10, is still accepted: the level stays empty.
 */
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
public class CandidateSkillRequest {

    @NotBlank(message = "Une compétence ne peut pas être vide")
    @Size(max = 100, message = "Une compétence ne doit pas dépasser 100 caractères")
    private String name;

    @Pattern(regexp = "BEGINNER|INTERMEDIATE|ADVANCED|EXPERT",
            message = "Niveau inconnu : BEGINNER, INTERMEDIATE, ADVANCED ou EXPERT")
    private String level;

    @Min(value = 0, message = "Le nombre d'années doit être compris entre 0 et 50")
    @Max(value = 50, message = "Le nombre d'années doit être compris entre 0 et 50")
    private Integer years;

    /** Old format: the name alone; Jackson skips the sanitizing deserializer here (BE-SEC-03). */
    @JsonCreator(mode = JsonCreator.Mode.DELEGATING)
    public static CandidateSkillRequest fromName(String name) {
        return new CandidateSkillRequest(name == null ? null : HtmlSanitizer.toPlainText(name), null, null);
    }

    public CandidateSkill toEntity() {
        return new CandidateSkill(name.trim(), level == null ? null : SkillLevel.valueOf(level), years);
    }
}
