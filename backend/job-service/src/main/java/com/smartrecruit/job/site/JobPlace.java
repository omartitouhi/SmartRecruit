package com.smartrecruit.job.site;

import java.text.Normalizer;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * The free text of a location, such as {@code "12 rue du Lac, Tunis"} or {@code "Paris, France"}, in the parts that search
 * engines and job boards ask for.
 *
 * @param street  null when the text only names a city
 * @param city    null when the text only names a country
 * @param country ISO code
 */
record JobPlace(String street, String city, String country) {

    /** ISO code by name, in French and in English. */
    private static final Map<String, String> COUNTRIES = new HashMap<>();

    static {
        for (String code : Locale.getISOCountries()) {
            Locale country = Locale.of("", code);
            COUNTRIES.put(key(country.getDisplayCountry(Locale.FRENCH)), code);
            COUNTRIES.put(key(country.getDisplayCountry(Locale.ENGLISH)), code);
        }
    }

    static JobPlace of(String location, String defaultCountry) {
        List<String> parts = new ArrayList<>(Arrays.stream((location == null ? "" : location).split(","))
                .map(String::strip).filter(part -> !part.isEmpty()).toList());
        String country = parts.isEmpty() ? null : COUNTRIES.get(key(parts.getLast()));
        if (country != null) {
            parts.removeLast();
        }
        String city = parts.isEmpty() ? null : parts.removeLast();
        return new JobPlace(parts.isEmpty() ? null : String.join(", ", parts), city, country == null ? defaultCountry : country);
    }

    private static String key(String name) {
        return Normalizer.normalize(name, Normalizer.Form.NFD).replaceAll("\\p{M}", "").toLowerCase(Locale.ROOT);
    }
}
