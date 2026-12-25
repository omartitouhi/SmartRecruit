package com.smartrecruit.application.offer;

import com.smartrecruit.application.exception.ApiException;
import org.springframework.http.HttpStatus;

import java.text.NumberFormat;
import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Fills the fields of a letter, such as {@code {salaire}} (BE-OFFER-01). */
final class OfferText {

    private static final Pattern FIELD = Pattern.compile("\\{([^{}\\s]{1,30})}");
    private static final DateTimeFormatter DAY = DateTimeFormatter.ofPattern("d MMMM yyyy", Locale.FRENCH);

    private OfferText() {
    }

    static String day(LocalDate day) {
        return DAY.format(day).replaceFirst("^1 ", "1er ");
    }

    static String salary(int salary) {
        return NumberFormat.getIntegerInstance(Locale.FRENCH).format(salary) + " TND brut par mois";
    }

    /** Null values are the optional terms left out. */
    private static Map<String, String> fields(OfferTerms terms, String candidate, String company) {
        Map<String, String> fields = new LinkedHashMap<>();
        fields.put("candidat", candidate);
        fields.put("entreprise", company);
        fields.put("poste", terms.jobTitle());
        fields.put("contrat", terms.contractType().label);
        fields.put("salaire", salary(terms.salary()));
        fields.put("debut", day(terms.startDate()));
        fields.put("fin", terms.endDate() == null ? null : day(terms.endDate()));
        fields.put("essai", terms.trialMonths() == null ? null : terms.trialMonths() + " mois");
        fields.put("lieu", terms.location());
        fields.put("avantages", terms.benefits() == null || terms.benefits().isBlank() ? null : terms.benefits().strip());
        fields.put("reponse", day(terms.answerBy()));
        return fields;
    }

    /** What the candidate will sign: 400 for an unknown field, an empty one, or a character the PDF cannot print. */
    static String complete(String content, OfferTerms terms, String candidate, String company) {
        String text = fill(content, fields(terms, candidate, company));
        for (String part : new String[]{text, candidate, company, terms.jobTitle(), terms.location()}) {
            requirePrintable(part);
        }
        return text;
    }

    static void requirePrintable(String text) {
        OfferPdf.unprintable(text).ifPresent(character -> {
            throw new ApiException(HttpStatus.BAD_REQUEST, "Le caractère « " + character
                    + " » ne peut pas figurer dans le document signé : utilisez l'alphabet latin");
        });
    }

    private static String fill(String content, Map<String, String> fields) {
        Matcher matcher = FIELD.matcher(content);
        StringBuilder text = new StringBuilder();
        while (matcher.find()) {
            String value = fields.get(matcher.group(1));
            if (value == null) {
                throw new ApiException(HttpStatus.BAD_REQUEST, fields.containsKey(matcher.group(1))
                        ? "La lettre utilise {" + matcher.group(1) + "}, qui n'est pas renseigné"
                        : "Champ inconnu dans la lettre : {" + matcher.group(1) + "}");
            }
            matcher.appendReplacement(text, Matcher.quoteReplacement(value));
        }
        return matcher.appendTail(text).toString();
    }
}
