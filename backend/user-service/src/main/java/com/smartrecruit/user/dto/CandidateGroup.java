package com.smartrecruit.user.dto;

import java.time.LocalDate;
import java.time.YearMonth;
import java.time.temporal.ChronoUnit;
import java.util.Collection;
import java.util.Comparator;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Groups a candidate belongs to in the fairness statistics (BE-FAIR-02): what they wrote in their profile, reduced to a
 * band. Each field is null when the profile does not say. Gender, origin and age are neither collected nor deduced.
 *
 * @param education  highest degree: BAC, BAC_2, BAC_3, BAC_5 or BAC_8
 * @param location   city, without the country or the postcode
 * @param experience UNDER_2, FROM_2_TO_5, FROM_5_TO_8 or OVER_8 (years, overlapping jobs counted once)
 */
public record CandidateGroup(String education, String location, String experience) {

    /** A job; {@code end} null while it lasts. */
    public record Period(YearMonth start, YearMonth end) {
    }

    private record Degree(int years, Pattern pattern) {

        static Degree of(int years, String regex) {
            return new Degree(years, Pattern.compile(regex, Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE));
        }
    }

    /** Same reading of the degrees as ai-service ({@code rules_match.py}): the first pattern found wins. */
    private static final List<Degree> DEGREES = List.of(
            Degree.of(8, "doctorat|phd"),
            Degree.of(5, "master|mast[eè]re|ing[ée]nieur|mba"),
            Degree.of(3, "licence|license|bachelor|ma[iî]trise"),
            Degree.of(2, "bts|dut|deug|technicien\\s+sup[ée]rieur"),
            Degree.of(1, "baccalaur[ée]at|\\bbac\\b"));
    private static final Pattern EXPLICIT_YEARS = Pattern.compile("\\bbac(?:calaur[ée]at)?\\s*\\+\\s*(\\d)", Pattern.CASE_INSENSITIVE);

    public static CandidateGroup of(Collection<String> degrees, String location, Collection<Period> jobs, LocalDate today) {
        return new CandidateGroup(education(degrees), city(location), experience(jobs, YearMonth.from(today)));
    }

    private static String education(Collection<String> degrees) {
        int years = degrees.stream().filter(degree -> degree != null).mapToInt(CandidateGroup::years).max().orElse(0);
        if (years == 0) {
            return null;
        }
        return years >= 8 ? "BAC_8" : years >= 5 ? "BAC_5" : years >= 3 ? "BAC_3" : years == 2 ? "BAC_2" : "BAC";
    }

    /** 0 for a degree that is not recognised. */
    private static int years(String degree) {
        Matcher explicit = EXPLICIT_YEARS.matcher(degree);
        if (explicit.find()) {
            return Math.max(1, Character.digit(explicit.group(1).charAt(0), 10));
        }
        return DEGREES.stream().filter(known -> known.pattern().matcher(degree).find()).mapToInt(Degree::years).findFirst().orElse(0);
    }

    private static String city(String location) {
        if (location == null) {
            return null;
        }
        String city = location.split("[,(]", 2)[0].replaceAll("\\d+", " ").strip().replaceAll("\\s+", " ");
        return city.isEmpty() ? null : city;
    }

    private static String experience(Collection<Period> jobs, YearMonth today) {
        List<Period> sorted = jobs.stream().filter(job -> job.start() != null)
                .map(job -> new Period(job.start(), job.end() == null ? today : job.end()))
                .sorted(Comparator.comparing(Period::start)).toList();
        if (sorted.isEmpty()) {
            return null;
        }
        long months = 0;
        YearMonth covered = null;
        for (Period job : sorted) {
            YearMonth from = covered == null || job.start().isAfter(covered) ? job.start() : covered;
            if (job.end().isAfter(from)) {
                months += ChronoUnit.MONTHS.between(from, job.end());
                covered = job.end();
            }
        }
        return months < 24 ? "UNDER_2" : months < 60 ? "FROM_2_TO_5" : months < 96 ? "FROM_5_TO_8" : "OVER_8";
    }
}
