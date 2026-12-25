package com.smartrecruit.user.dto;

import com.smartrecruit.user.dto.CandidateGroup.Period;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

import java.time.LocalDate;
import java.time.YearMonth;
import java.util.Arrays;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

/** BE-FAIR-02 — bands of the fairness statistics. */
class CandidateGroupTest {

    private static final LocalDate TODAY = LocalDate.of(2026, 12, 25);

    private static CandidateGroup of(List<String> degrees, String location, Period... jobs) {
        return CandidateGroup.of(degrees, location, List.of(jobs), TODAY);
    }

    private static Period job(String start, String end) {
        return new Period(YearMonth.parse(start), end == null ? null : YearMonth.parse(end));
    }

    @ParameterizedTest
    @CsvSource(textBlock = """
            Baccalauréat scientifique, BAC
            BTS informatique, BAC_2
            Licence en gestion, BAC_3
            Bac + 4 commerce, BAC_3
            Diplôme national d'ingénieur, BAC_5
            Mastère professionnel, BAC_5
            Doctorat en chimie, BAC_8
            Bac+8, BAC_8
            Certificat de cuisine,
            """)
    void aDegreeGivesItsLevel(String degree, String level) {
        assertThat(of(List.of(degree), null).education()).isEqualTo(level);
    }

    @Test
    void theHighestDegreeCounts() {
        assertThat(of(Arrays.asList("Baccalauréat", "Master", null, "Licence"), null).education()).isEqualTo("BAC_5");
    }

    @Test
    void theCityLosesItsCountryAndPostcode() {
        assertThat(of(List.of(), "Tunis, Tunisie").location()).isEqualTo("Tunis");
        assertThat(of(List.of(), "75001  Paris (France)").location()).isEqualTo("Paris");
        assertThat(of(List.of(), " ").location()).isNull();
        assertThat(of(List.of(), null).location()).isNull();
    }

    @Test
    void overlappingJobsCountOnce() {
        assertThat(of(List.of(), null).experience()).isNull();
        assertThat(of(List.of(), null, new Period(null, null)).experience()).isNull();
        assertThat(of(List.of(), null, job("2025-06", null)).experience()).isEqualTo("UNDER_2");
        assertThat(of(List.of(), null, job("2020-01", "2023-01"), job("2021-01", "2022-01"), job("2022-01", "2024-01")).experience())
                .isEqualTo("FROM_2_TO_5");
        assertThat(of(List.of(), null, job("2015-01", "2018-01"), job("2020-01", "2023-01")).experience()).isEqualTo("FROM_5_TO_8");
        assertThat(of(List.of(), null, job("2010-01", null)).experience()).isEqualTo("OVER_8");
    }
}
