package com.smartrecruit.job.model;

import java.util.List;
import java.util.UUID;

/** Code a candidate handed in for an exercise (BE-CODE-02); {@code outcomes}: one per hidden case, in order, null until graded. */
public record CodeSubmission(UUID exerciseId, CodeLanguage language, String code, List<Outcome> outcomes) {

    public enum Verdict {
        PASSED, WRONG, ERROR, TIMEOUT, MEMORY_LIMIT, OUTPUT_LIMIT
    }

    /** {@code output}: what the program printed, or its error; shortened. */
    public record Outcome(Verdict verdict, String output, int durationMs) {
    }

    public long passed() {
        return outcomes == null ? 0 : outcomes.stream().filter(o -> o.verdict() == Verdict.PASSED).count();
    }
}
