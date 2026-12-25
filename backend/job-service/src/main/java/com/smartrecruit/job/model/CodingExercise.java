package com.smartrecruit.job.model;

import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * Exercise of a technical test solved by writing a program (BE-CODE-02): it reads its input and prints its answer.
 * {@code starters}: code the editor opens with, by language, optional.
 */
public record CodingExercise(UUID id, String title, String statement, int points, List<CodeLanguage> languages,
                             Map<CodeLanguage, String> starters, List<Case> cases) {

    /** The candidate sees the visible cases and tries them freely; only the hidden ones count, and are never sent to them. */
    public record Case(String input, String expected, boolean hidden) {

        /** Trailing spaces and line breaks do not count: they cannot be seen. */
        public boolean accepts(String output) {
            return normalized(output).equals(normalized(expected));
        }

        private static String normalized(String text) {
            return text.stripTrailing().lines().map(String::stripTrailing).reduce("", (all, line) -> all + line + "\n");
        }
    }

    public List<Case> visibleCases() {
        return cases.stream().filter(c -> !c.hidden()).toList();
    }

    public List<Case> hiddenCases() {
        return cases.stream().filter(Case::hidden).toList();
    }
}
