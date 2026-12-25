package com.smartrecruit.application.service;

import com.smartrecruit.application.model.InterviewMode;

import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.regex.Pattern;

/**
 * Renders a confirmed interview as an iCalendar (RFC 5545) document (BE-INT-02): one VEVENT, times in UTC,
 * TEXT values escaped, lines folded at 75 octets and ended by CRLF.
 */
public final class InterviewCalendar {

    static final String CRLF = "\r\n";
    private static final int MAX_LINE_OCTETS = 75;
    private static final DateTimeFormatter UTC = DateTimeFormatter.ofPattern("yyyyMMdd'T'HHmmss'Z'").withZone(ZoneOffset.UTC);
    private static final Pattern WEB_LINK = Pattern.compile("^https?://\\S+$", Pattern.CASE_INSENSITIVE);

    /** What the event is made of; {@code location} is an address or a video-call link, {@code jobTitle} may be null. */
    public record Event(UUID applicationId, int round, Instant startsAt, int durationMinutes, InterviewMode mode, String location,
                        String jobTitle, Instant stampedAt) {
    }

    private InterviewCalendar() {
    }

    public static String render(Event event) {
        String title = event.jobTitle() == null || event.jobTitle().isBlank()
                ? "Entretien SmartRecruit" : "Entretien – " + event.jobTitle().strip();
        String location = event.location() == null ? null : event.location().strip();
        boolean link = location != null && WEB_LINK.matcher(location).matches();

        List<String> lines = new ArrayList<>();
        lines.add("BEGIN:VCALENDAR");
        lines.add("VERSION:2.0");
        lines.add("PRODID:-//SmartRecruit//Entretiens//FR");
        lines.add("CALSCALE:GREGORIAN");
        lines.add("METHOD:PUBLISH");
        lines.add("BEGIN:VEVENT");
        lines.add("UID:interview-" + event.applicationId() + (event.round() > 1 ? "-" + event.round() : "") + "@smartrecruit");
        lines.add("DTSTAMP:" + UTC.format(event.stampedAt()));
        lines.add("DTSTART:" + UTC.format(event.startsAt()));
        lines.add("DTEND:" + UTC.format(event.startsAt().plusSeconds(event.durationMinutes() * 60L)));
        lines.add("SUMMARY:" + text(title));
        StringBuilder description = new StringBuilder("Entretien ").append(modeLabel(event.mode()));
        if (event.jobTitle() != null && !event.jobTitle().isBlank()) {
            description.append(" pour l'offre « ").append(event.jobTitle().strip()).append(" »");
        }
        description.append('.');
        if (link) {
            description.append("\nLien : ").append(location);
        }
        lines.add("DESCRIPTION:" + text(description.toString()));
        if (link) {
            lines.add("URL:" + location);
            lines.add("LOCATION:" + text(location));
        } else if (location != null && !location.isEmpty()) {
            lines.add("LOCATION:" + text(location));
        }
        lines.add("STATUS:CONFIRMED");
        lines.add("TRANSP:OPAQUE");
        lines.add("END:VEVENT");
        lines.add("END:VCALENDAR");

        StringBuilder out = new StringBuilder();
        lines.forEach(line -> out.append(fold(line)).append(CRLF));
        return out.toString();
    }

    static String modeLabel(InterviewMode mode) {
        if (mode == null) {
            return "";
        }
        return switch (mode) {
            case VIDEO -> "en visio";
            case ON_SITE -> "sur site";
            case PHONE -> "par téléphone";
        };
    }

    /** RFC 5545 §3.3.11: backslash, semicolon and comma escaped, line breaks as {@code \n}, other controls dropped. */
    static String text(String value) {
        StringBuilder out = new StringBuilder(value.length());
        for (int i = 0; i < value.length(); i++) {
            char c = value.charAt(i);
            switch (c) {
                case '\\' -> out.append("\\\\");
                case ';' -> out.append("\\;");
                case ',' -> out.append("\\,");
                case '\n' -> out.append("\\n");
                case '\r' -> {
                    if (i + 1 >= value.length() || value.charAt(i + 1) != '\n') {
                        out.append("\\n");
                    }
                }
                default -> {
                    if (c >= 0x20 && c != 0x7f) {
                        out.append(c);
                    }
                }
            }
        }
        return out.toString();
    }

    /** RFC 5545 §3.1: lines longer than 75 octets continue on the next line after CRLF and one space. */
    static String fold(String line) {
        StringBuilder out = new StringBuilder();
        int octets = 0;
        int limit = MAX_LINE_OCTETS;
        for (int i = 0; i < line.length(); ) {
            int codePoint = line.codePointAt(i);
            int size = new String(Character.toChars(codePoint)).getBytes(StandardCharsets.UTF_8).length;
            if (octets + size > limit) {
                out.append(CRLF).append(' ');
                octets = 0;
                limit = MAX_LINE_OCTETS - 1;
            }
            out.appendCodePoint(codePoint);
            octets += size;
            i += Character.charCount(codePoint);
        }
        return out.toString();
    }
}
