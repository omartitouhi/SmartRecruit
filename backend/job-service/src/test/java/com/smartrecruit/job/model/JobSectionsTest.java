package com.smartrecruit.job.model;

import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

/** BE-JOB-17 / BE-JOB-18: sections, their concatenation, and how rows written before are read. */
class JobSectionsTest {

    @Test
    void missionsAloneAreTheDescription() {
        assertThat(new JobSections("Coder", " ", null).description()).isEqualTo("Coder");
        assertThat(new JobSections("Coder", " ", "").profile()).isNull();
    }

    @Test
    void everySectionComesUnderItsTitle() {
        assertThat(new JobSections("Coder", null, "Mutuelle").description())
                .isEqualTo("Missions\nCoder\n\nCe que nous offrons\nMutuelle");
    }

    @Test
    void offerWithoutSectionsExposesItsDescriptionAsMissions() {
        Job legacy = Job.builder().description("Ancienne description").build();
        assertThat(JobSections.of(legacy)).isEqualTo(new JobSections("Ancienne description", null, null));

        Job structured = Job.builder().description("ignored").missions("M").offer("O").build();
        assertThat(JobSections.of(structured)).isEqualTo(new JobSections("M", null, "O"));
    }

    @Test
    void skillsStoredWithoutFlagNorWeightAreMandatoryWithWeightThree() {
        JobSkill legacy = new JobSkill("Java", null, null, null);
        assertThat(legacy.isMandatory()).isTrue();
        assertThat(legacy.effectiveWeight()).isEqualTo(JobSkill.DEFAULT_WEIGHT);
        assertThat(legacy.normalized()).isEqualTo(JobSkill.of("Java"));
        assertThat(new JobSkill("Go", false, 1, 2).normalized()).isEqualTo(new JobSkill("Go", false, 1, 2));
    }
}
