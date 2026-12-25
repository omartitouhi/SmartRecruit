package com.smartrecruit.application.offer;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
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
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

/** Checklist every new hire of a company starts with (BE-OFFER-04). */
@Entity
@Table(name = "onboarding_templates")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class OnboardingTemplate {

    /**
     * @param forCandidate always true for a document
     * @param assigneeId   member of the team; null for the person in charge of the arrival
     * @param dueDays      days after the first day, negative before it
     */
    public record Item(
            @NotNull(message = "Le type est obligatoire") OnboardingItem.Kind kind,
            @NotBlank(message = "Le titre est obligatoire") @Size(max = 150, message = "150 caractères au plus") String title,
            @Size(max = 1000, message = "1000 caractères au plus") String description,
            boolean forCandidate, UUID assigneeId,
            @Min(value = -90, message = "De 90 jours avant à 180 jours après") @Max(value = 180, message = "De 90 jours avant à 180 jours après") int dueDays) {
    }

    /** What a company without its own checklist follows. */
    static final List<Item> STANDARD = List.of(
            new Item(OnboardingItem.Kind.DOCUMENT, "Pièce d'identité", "Carte d'identité ou passeport en cours de validité.", true, null, -7),
            new Item(OnboardingItem.Kind.DOCUMENT, "Relevé d'identité bancaire", "Pour le versement du salaire.", true, null, -7),
            new Item(OnboardingItem.Kind.DOCUMENT, "Diplôme le plus élevé", null, true, null, -7),
            new Item(OnboardingItem.Kind.TASK, "Préparer le poste de travail", "Ordinateur, badge et place.", false, null, -3),
            new Item(OnboardingItem.Kind.TASK, "Créer les comptes et les accès", null, false, null, -1),
            new Item(OnboardingItem.Kind.TASK, "Accueillir et présenter l'équipe", null, false, null, 0));

    @Id
    private UUID companyId;

    @JdbcTypeCode(SqlTypes.JSON)
    @Column(nullable = false)
    private List<Item> items;

    private Instant updatedAt;
}
