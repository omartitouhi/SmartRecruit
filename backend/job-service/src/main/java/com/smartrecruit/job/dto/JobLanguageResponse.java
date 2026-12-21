package com.smartrecruit.job.dto;

import com.smartrecruit.job.model.JobLanguage;
import com.smartrecruit.job.model.LanguageLevel;

/** One element of {@code requiredLanguages} (BE-JOB-19). */
public record JobLanguageResponse(String language, LanguageLevel minLevel) {

    public static JobLanguageResponse from(JobLanguage language) {
        return new JobLanguageResponse(language.getLanguage(), language.getMinLevel());
    }
}
