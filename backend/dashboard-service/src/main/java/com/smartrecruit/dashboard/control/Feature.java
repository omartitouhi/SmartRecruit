package com.smartrecruit.dashboard.control;

import com.fasterxml.jackson.annotation.JsonValue;

import java.util.Locale;
import java.util.Optional;
import java.util.stream.Stream;

/** What an admin may switch off. The gateway holds the paths of each one ({@code features.paths}), under the same key. */
public enum Feature {

    AI_RECOMMENDATION, AI_SKILL_GAP, AI_CAREER_PATH, AI_PRACTICE, AI_ASSISTANT, AI_TRACKER, AI_COPILOT, AI_OFFER_WRITING,
    CV_IMPORT, CAMPAIGNS, MENTORING, EVENTS;

    @JsonValue
    public String key() {
        return name().toLowerCase(Locale.ROOT).replace('_', '-');
    }

    static Optional<Feature> of(String key) {
        return Stream.of(values()).filter(feature -> feature.key().equals(key)).findFirst();
    }
}
