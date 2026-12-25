package com.smartrecruit.application.offer;

import jakarta.validation.constraints.AssertTrue;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import java.time.LocalDate;

/**
 * What the company offers (BE-OFFER-01), kept as JSON.
 *
 * @param salary      gross, per month, in TND like the salaries of the job offers
 * @param endDate     required for a CDD
 * @param trialMonths null without trial period
 * @param answerBy    last day to accept
 */
public record OfferTerms(
        @NotBlank(message = "Le poste est obligatoire") @Size(max = 200, message = "200 caractères au plus") String jobTitle,
        @NotNull(message = "Le contrat est obligatoire") Contract contractType,
        @NotNull(message = "Le salaire est obligatoire") @Min(value = 1, message = "Le salaire doit être positif")
        @Max(value = 1_000_000, message = "Le salaire est trop élevé") Integer salary,
        @NotNull(message = "La date de début est obligatoire") LocalDate startDate,
        LocalDate endDate,
        @Min(value = 1, message = "De 1 à 12 mois") @Max(value = 12, message = "De 1 à 12 mois") Integer trialMonths,
        @NotBlank(message = "Le lieu est obligatoire") @Size(max = 200, message = "200 caractères au plus") String location,
        @Size(max = 1000, message = "1000 caractères au plus") String benefits,
        @NotNull(message = "La date limite de réponse est obligatoire") LocalDate answerBy) {

    public enum Contract {
        CDI("contrat à durée indéterminée (CDI)"), CDD("contrat à durée déterminée (CDD)"), STAGE("convention de stage"),
        ALTERNANCE("contrat en alternance"), FREELANCE("contrat de prestation (freelance)");

        final String label;

        Contract(String label) {
            this.label = label;
        }
    }

    @AssertTrue(message = "La date de fin doit suivre la date de début, et un CDD en a une")
    boolean isEndDateValid() {
        return endDate == null ? contractType != Contract.CDD : startDate == null || endDate.isAfter(startDate);
    }

    @AssertTrue(message = "La réponse est attendue au plus tard le jour du début")
    boolean isAnswerByValid() {
        return answerBy == null || startDate == null || !answerBy.isAfter(startDate);
    }
}
