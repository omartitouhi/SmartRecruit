package com.smartrecruit.user.dto;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/** Short free-text labels of a company: benefits, values, technologies (BE-COMP-14 to BE-COMP-16). */
public final class Labels {

    private Labels() {
    }

    /**
     * Trims the labels and drops the repeated ones ignoring case (the first spelling wins). A null or
     * blank label is kept as an empty string, for validation to reject.
     */
    public static List<String> clean(List<String> labels) {
        if (labels == null) {
            return null;
        }
        Map<String, String> byKey = new LinkedHashMap<>();
        for (String label : labels) {
            String text = label == null ? "" : label.strip();
            byKey.putIfAbsent(text.toLowerCase(Locale.ROOT), text);
        }
        return List.copyOf(byKey.values());
    }
}
