package com.smartrecruit.user.service;

import com.smartrecruit.user.exception.ApiException;
import com.smartrecruit.user.model.CandidateLanguage;
import com.smartrecruit.user.model.CandidateProfile;
import com.smartrecruit.user.model.CandidateSkill;
import com.smartrecruit.user.repository.CandidateProfileRepository;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import lombok.RequiredArgsConstructor;
import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.pdmodel.PDPage;
import org.apache.pdfbox.pdmodel.PDPageContentStream;
import org.apache.pdfbox.pdmodel.common.PDRectangle;
import org.apache.pdfbox.pdmodel.font.PDFont;
import org.apache.pdfbox.pdmodel.font.PDType1Font;
import org.apache.pdfbox.pdmodel.font.Standard14Fonts.FontName;
import org.apache.pdfbox.pdmodel.font.encoding.GlyphList;
import org.apache.pdfbox.pdmodel.font.encoding.WinAnsiEncoding;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.awt.Color;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.time.YearMonth;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;
import java.util.stream.Collectors;
import java.util.stream.Stream;

/** BE-USER-08: CV in PDF written from the profile, in one of three layouts, or adapted to an offer (BE-USER-16). */
@Service
@RequiredArgsConstructor
public class ResumePdfService {

    /** {@code band}: the name is written on a coloured strip. */
    private record Style(FontName regular, FontName bold, Color accent, float size, float margin, boolean band) {
    }

    private static final Map<String, Style> STYLES = Map.of(
            "classique", new Style(FontName.TIMES_ROMAN, FontName.TIMES_BOLD, Color.BLACK, 11, 56, false),
            "moderne", new Style(FontName.HELVETICA, FontName.HELVETICA_BOLD, new Color(0x0A, 0x5E, 0xB8), 10.5f, 50, true),
            "compact", new Style(FontName.HELVETICA, FontName.HELVETICA_BOLD, new Color(0x33, 0x33, 0x33), 9, 36, false));
    private static final DateTimeFormatter MONTH = DateTimeFormatter.ofPattern("MM/yyyy");

    private final CandidateProfileRepository profiles;

    /**
     * How the profile is presented for one offer.
     *
     * @param skills those to show, in this order; one that is not in the profile is left out
     */
    public record Adaptation(@NotNull String template, @Size(max = 200) String headline, @Size(max = 2000) String about,
                             @NotNull @Size(max = 100) List<@NotNull @Size(max = 100) String> skills) {
    }

    /** 400 for an unknown template, 404 without a profile. */
    @Transactional(readOnly = true)
    public byte[] generate(UUID candidateId, String template) {
        return generate(candidateId, template, null);
    }

    /** The experience, the education and the languages stay those of the profile: nothing can be added for an offer. */
    @Transactional(readOnly = true)
    public byte[] generate(UUID candidateId, Adaptation adaptation) {
        return generate(candidateId, adaptation.template(), adaptation);
    }

    private byte[] generate(UUID candidateId, String template, Adaptation adaptation) {
        Style style = STYLES.get(template);
        if (style == null) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "Modèle inconnu : choisissez classique, moderne ou compact");
        }
        CandidateProfile profile = profiles.findById(candidateId)
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "Créez d'abord votre profil"));
        try (PDDocument document = new PDDocument(); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            document.getDocumentInformation().setTitle("CV " + profile.getFirstName() + " " + profile.getLastName());
            try (Writer writer = new Writer(document, style)) {
                write(writer, profile, adaptation == null ? asIs(profile) : adaptation);
            }
            document.save(out);
            return out.toByteArray();
        } catch (IOException e) {
            throw new UncheckedIOException("Génération du CV impossible", e);
        }
    }

    private static Adaptation asIs(CandidateProfile p) {
        return new Adaptation(null, p.getHeadline(), p.getAbout(), p.getSkills().stream().map(CandidateSkill::getName).toList());
    }

    private static void write(Writer pdf, CandidateProfile p, Adaptation shown) throws IOException {
        pdf.header(p.getFirstName() + " " + p.getLastName(), shown.headline(), join(" | ", p.getEmail(), p.getPhone(), p.getLocation()));
        if (shown.about() != null && !shown.about().isBlank()) {
            pdf.section("Profil");
            pdf.text(shown.about());
        }
        if (!p.getExperiences().isEmpty()) {
            pdf.section("Expérience");
            for (var e : p.getExperiences()) {
                pdf.entry(join(", ", e.getTitle(), e.getCompany()), period(e.getStartDate(), e.getEndDate()));
                pdf.text(e.getDescription());
            }
        }
        if (!p.getEducation().isEmpty()) {
            pdf.section("Formation");
            for (var e : p.getEducation()) {
                pdf.entry(join(", ", e.getDegree(), e.getInstitution()), e.getYear() == null ? "" : e.getYear().toString());
            }
        }
        list(pdf, "Compétences", shown.skills().stream().filter(name -> p.getSkills().stream().anyMatch(s -> s.getName().equalsIgnoreCase(name)))
                .toList());
        list(pdf, "Langues", p.getLanguages().stream().map(ResumePdfService::language).toList());
        if (!p.getCertifications().isEmpty()) {
            pdf.section("Certifications");
            for (var c : p.getCertifications()) {
                pdf.entry(join(", ", c.getName(), c.getIssuer()), c.getIssuedAt() == null ? "" : MONTH.format(c.getIssuedAt()));
            }
        }
        list(pdf, "Qualités", p.getSoftSkills());
        list(pdf, "Centres d'intérêt", p.getInterests());
    }

    private static void list(Writer pdf, String title, List<String> values) throws IOException {
        if (!values.isEmpty()) {
            pdf.section(title);
            pdf.text(String.join(", ", values));
        }
    }

    private static String language(CandidateLanguage language) {
        if (language.getLevel() == null) {
            return language.getLanguage();
        }
        String level = language.getLevel().name();
        return language.getLanguage() + " (" + ("NATIVE".equals(level) ? "langue maternelle" : level) + ")";
    }

    private static String period(YearMonth start, YearMonth end) {
        if (start == null) {
            return end == null ? "" : MONTH.format(end);
        }
        return MONTH.format(start) + " - " + (end == null ? "aujourd'hui" : MONTH.format(end));
    }

    private static String join(String separator, String... parts) {
        return Stream.of(parts).filter(Objects::nonNull).filter(part -> !part.isBlank()).collect(Collectors.joining(separator));
    }

    /** Writes lines from top to bottom and opens a new page when one is full. */
    private static final class Writer implements AutoCloseable {

        private static final PDRectangle PAGE = PDRectangle.A4;
        private static final float LEADING = 1.35f;
        private static final float BAND = 110;

        private final PDDocument document;
        private final Style style;
        private final PDFont regular;
        private final PDFont bold;
        private PDPageContentStream page;
        private float y;

        Writer(PDDocument document, Style style) throws IOException {
            this.document = document;
            this.style = style;
            this.regular = new PDType1Font(style.regular());
            this.bold = new PDType1Font(style.bold());
            newPage();
        }

        private void newPage() throws IOException {
            close();
            PDPage sheet = new PDPage(PAGE);
            document.addPage(sheet);
            page = new PDPageContentStream(document, sheet);
            y = PAGE.getHeight() - style.margin();
        }

        void header(String name, String headline, String contact) throws IOException {
            if (style.band()) {
                page.setNonStrokingColor(style.accent());
                page.addRect(0, PAGE.getHeight() - BAND, PAGE.getWidth(), BAND);
                page.fill();
                y = PAGE.getHeight() - 14;
            }
            Color color = style.band() ? Color.WHITE : style.accent();
            // On the strip each part keeps to one line, so that no white text runs onto the white page.
            lines(style.band() ? fit(name, bold, style.size() * 2) : name, bold, style.size() * 2, color);
            lines(style.band() ? fit(headline, regular, style.size() * 1.2f) : headline, regular, style.size() * 1.2f, color);
            lines(style.band() ? fit(contact, regular, style.size()) : contact, regular, style.size(),
                    style.band() ? Color.WHITE : Color.DARK_GRAY);
            if (style.band()) {
                y = PAGE.getHeight() - BAND - style.size();
            }
        }

        void section(String title) throws IOException {
            y -= style.size();
            room(style.size() * 5);
            lines(title, bold, style.size() * 1.25f, style.accent());
            y -= style.size() * 0.4f;
            page.setStrokingColor(style.accent());
            page.setLineWidth(0.6f);
            page.moveTo(style.margin(), y);
            page.lineTo(PAGE.getWidth() - style.margin(), y);
            page.stroke();
        }

        void entry(String title, String date) throws IOException {
            room(style.size() * 3);
            lines(date.isEmpty() ? title : title + "  (" + date + ")", bold, style.size(), Color.BLACK);
        }

        void text(String text) throws IOException {
            lines(text, regular, style.size(), Color.BLACK);
        }

        private void room(float height) throws IOException {
            if (y - height < style.margin()) {
                newPage();
            }
        }

        private float textWidth() {
            return PAGE.getWidth() - 2 * style.margin();
        }

        private String fit(String text, PDFont font, float size) throws IOException {
            if (text == null) {
                return null;
            }
            String line = printable(text);
            // Grown from the start, not shortened from the end: a long text without spaces would take seconds.
            int end = Math.min(1, line.length());
            while (end < line.length() && width(line.substring(0, end + 1), font, size) <= textWidth()) {
                end++;
            }
            return line.substring(0, end);
        }

        private void lines(String text, PDFont font, float size, Color color) throws IOException {
            if (text == null || text.isBlank()) {
                return;
            }
            for (String paragraph : text.strip().split("\\R")) {
                String line = "";
                for (String word : words(printable(paragraph), font, size)) {
                    String longer = line.isEmpty() ? word : line + " " + word;
                    if (!line.isEmpty() && width(longer, font, size) > textWidth()) {
                        show(line, font, size, color);
                        longer = word;
                    }
                    line = longer;
                }
                show(line, font, size, color);
            }
        }

        /** A word longer than a line (a web address) is cut into pieces. */
        private List<String> words(String text, PDFont font, float size) throws IOException {
            List<String> words = new ArrayList<>();
            for (String word : text.split(" +")) {
                String rest = word;
                while (width(rest, font, size) > textWidth()) {
                    String piece = fit(rest, font, size);
                    words.add(piece);
                    rest = rest.substring(piece.length());
                }
                words.add(rest);
            }
            return words;
        }

        private void show(String line, PDFont font, float size, Color color) throws IOException {
            room(size * LEADING);
            y -= size * LEADING;
            page.beginText();
            page.setFont(font, size);
            page.setNonStrokingColor(color);
            page.newLineAtOffset(style.margin(), y);
            page.showText(line);
            page.endText();
        }

        private static float width(String text, PDFont font, float size) throws IOException {
            return font.getStringWidth(text) / 1000 * size;
        }

        /** The built-in fonts only know Latin letters: any other character would fail the whole file. */
        // ponytail: Latin only, embed a Unicode font to print Arabic names
        private static String printable(String text) {
            StringBuilder result = new StringBuilder();
            text.codePoints().forEach(c -> {
                if (Character.isWhitespace(c) || c == 0xA0 || c == 0x202F) {
                    result.append(' ');
                } else if (!Character.isISOControl(c)) {
                    boolean known = WinAnsiEncoding.INSTANCE.contains(GlyphList.getAdobeGlyphList().codePointToName(c));
                    result.append(known ? Character.toString(c) : "?");
                }
            });
            return result.toString().strip();
        }

        @Override
        public void close() throws IOException {
            if (page != null) {
                page.close();
                page = null;
            }
        }
    }
}
