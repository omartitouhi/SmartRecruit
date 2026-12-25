package com.smartrecruit.job.site;

import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

class JobPlaceTest {

    @Test
    void readsTheStreetTheCityAndTheCountry() {
        assertThat(JobPlace.of("Tunis", "TN")).isEqualTo(new JobPlace(null, "Tunis", "TN"));
        assertThat(JobPlace.of("12 rue du Lac, Berges du Lac, Tunis", "TN")).isEqualTo(new JobPlace("12 rue du Lac, Berges du Lac", "Tunis", "TN"));
        assertThat(JobPlace.of("Paris, France", "TN")).isEqualTo(new JobPlace(null, "Paris", "FR"));
        assertThat(JobPlace.of("Alger, ALGERIE", "TN")).isEqualTo(new JobPlace(null, "Alger", "DZ"));
        assertThat(JobPlace.of("Tunisie", "FR")).isEqualTo(new JobPlace(null, null, "TN"));
        assertThat(JobPlace.of(null, "TN")).isEqualTo(new JobPlace(null, null, "TN"));
    }
}
