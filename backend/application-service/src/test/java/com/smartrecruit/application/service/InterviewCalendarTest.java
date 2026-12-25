package com.smartrecruit.application.service;

import com.smartrecruit.application.model.InterviewMode;
import org.junit.jupiter.api.Test;

import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.Arrays;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/** BE-INT-02: RFC 5545 escaping, folding and line endings. */
class InterviewCalendarTest {

    private static final Instant START = Instant.parse("2027-03-04T09:30:00Z");

    @Test
    void textValuesAreEscapedAndControlCharactersDropped() {
        assertThat(InterviewCalendar.text("a\\b;c,d\ne\r\nf\rg\u0007h")).isEqualTo("a\\\\b\\;c\\,d\\ne\\nf\\ngh");
    }

    @Test
    void longLinesAreFoldedAt75OctetsWithoutSplittingCharacters() {
        String line = "SUMMARY:" + "é".repeat(80);
        String folded = InterviewCalendar.fold(line);

        assertThat(folded.replace("\r\n ", "")).isEqualTo(line);
        Arrays.stream(folded.split("\r\n")).forEach(part ->
                assertThat(part.getBytes(StandardCharsets.UTF_8).length).isLessThanOrEqualTo(75));
        assertThat(InterviewCalendar.fold("SHORT:x")).isEqualTo("SHORT:x");
    }

    @Test
    void rendersEveryModeAndOmitsAnEmptyLocation() {
        UUID id = UUID.randomUUID();
        String phone = InterviewCalendar.render(new InterviewCalendar.Event(id, 1, START, 30, InterviewMode.PHONE, null,
                "Data, Engineer; senior", START));
        assertThat(phone).contains("DTSTART:20270304T093000Z\r\n", "DTEND:20270304T100000Z\r\n",
                "SUMMARY:Entretien – Data\\, Engineer\\; senior\r\n", "par téléphone").doesNotContain("LOCATION", "URL:");

        String onSite = InterviewCalendar.render(new InterviewCalendar.Event(id, 1, START, 60, InterviewMode.ON_SITE, "  ",
                " ", START));
        assertThat(onSite).contains("SUMMARY:Entretien SmartRecruit\r\n", "sur site").doesNotContain("LOCATION");

        assertThat(InterviewCalendar.render(new InterviewCalendar.Event(id, 1, START, 60, null, "Salle B", null, START)))
                .contains("LOCATION:Salle B\r\n");
        assertThat(InterviewCalendar.modeLabel(InterviewMode.VIDEO)).isEqualTo("en visio");
    }
}
