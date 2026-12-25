package com.smartrecruit.application.offer;

import com.smartrecruit.application.offer.OfferLetter.Sent;
import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.pdmodel.PDPage;
import org.apache.pdfbox.pdmodel.PDPageContentStream;
import org.apache.pdfbox.pdmodel.PDPageContentStream.AppendMode;
import org.apache.pdfbox.pdmodel.common.PDRectangle;
import org.apache.pdfbox.pdmodel.font.PDFont;
import org.apache.pdfbox.pdmodel.font.PDType1Font;
import org.apache.pdfbox.pdmodel.font.Standard14Fonts.FontName;
import org.apache.pdfbox.pdmodel.font.encoding.GlyphList;
import org.apache.pdfbox.pdmodel.font.encoding.WinAnsiEncoding;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.time.Instant;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Optional;
import java.util.UUID;

/** The letter as a PDF, followed by the proof of signature once signed (BE-OFFER-03). */
final class OfferPdf {

    /** @param email of the account that signed, @param textHash SHA-256 of the text shown to the candidate */
    record Signature(String name, String email, UUID accountId, Instant at, Instant acceptedAt, String textHash) {
    }

    private static final PDRectangle PAGE = PDRectangle.A4;
    private static final float MARGIN = 60;
    private static final float SIZE = 11;
    private static final float LEADING = 1.45f;
    private static final DateTimeFormatter MOMENT = DateTimeFormatter.ofPattern("d MMMM yyyy 'à' HH:mm:ss 'UTC'", Locale.FRENCH)
            .withZone(ZoneOffset.UTC);

    private final PDDocument document;
    private final PDFont regular = new PDType1Font(FontName.HELVETICA);
    private final PDFont bold = new PDType1Font(FontName.HELVETICA_BOLD);
    private PDPageContentStream page;
    private float y;

    private OfferPdf(PDDocument document) {
        this.document = document;
    }

    /** @param signature null for a copy of an unsigned letter */
    static byte[] write(UUID letterId, Sent sent, Signature signature) {
        try (PDDocument document = new PDDocument(); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            document.getDocumentInformation().setTitle("Proposition d'embauche " + sent.companyName());
            OfferPdf pdf = new OfferPdf(document);
            pdf.newPage();
            pdf.letter(sent);
            if (signature != null) {
                pdf.proof(letterId, sent, signature);
            }
            pdf.page.close();
            pdf.footers((signature == null ? "Copie non signée" : "Document signé électroniquement") + " - " + letterId);
            document.save(out);
            return out.toByteArray();
        } catch (IOException e) {
            throw new UncheckedIOException("Génération de la proposition impossible", e);
        }
    }

    /** First character the built-in fonts do not have: they only know Latin letters. */
    static Optional<String> unprintable(String text) {
        return text.codePoints().filter(c -> !Character.isWhitespace(c) && !isSpace(c))
                .filter(c -> Character.isISOControl(c) || !WinAnsiEncoding.INSTANCE.contains(GlyphList.getAdobeGlyphList().codePointToName(c)))
                .mapToObj(Character::toString).findFirst();
    }

    private static boolean isSpace(int c) {
        return c == 0xA0 || c == 0x202F;
    }

    private void letter(Sent sent) throws IOException {
        write(sent.companyName(), bold, SIZE * 1.4f);
        y -= SIZE;
        write(sent.text(), regular, SIZE);
        y -= SIZE * 2;
        write("Pour " + sent.companyName() + " : " + sent.signatory() + ", le " + MOMENT.format(sent.at()), regular, SIZE);
    }

    private void proof(UUID letterId, Sent sent, Signature signature) throws IOException {
        page.close();
        newPage();
        write("Preuve de signature électronique", bold, SIZE * 1.4f);
        y -= SIZE;
        OfferTerms terms = sent.terms();
        row("Poste", terms.jobTitle());
        row("Contrat", terms.contractType().label);
        row("Rémunération", OfferText.salary(terms.salary()));
        row("Début", OfferText.day(terms.startDate()));
        if (terms.endDate() != null) {
            row("Fin", OfferText.day(terms.endDate()));
        }
        row("Lieu", terms.location());
        y -= SIZE;
        row("Proposition envoyée par", sent.signatory() + " (" + sent.companyName() + "), le " + MOMENT.format(sent.at()));
        row("Acceptée le", MOMENT.format(signature.acceptedAt()));
        row("Signée par", signature.name());
        row("Candidat", sent.candidateName());
        row("Compte SmartRecruit", signature.email() + " (" + signature.accountId() + ")");
        row("Signée le", MOMENT.format(signature.at()));
        row("Référence", letterId + ", version " + sent.revision());
        row("Empreinte SHA-256 du texte signé", signature.textHash());
        y -= SIZE;
        write("Le signataire, connecté à son compte, a lu la proposition, l'a acceptée, a saisi son nom et a confirmé vouloir la signer. "
                + "Il s'agit d'une signature électronique simple, sans certificat qualifié.", regular, SIZE * 0.9f);
    }

    private void row(String label, String value) throws IOException {
        write(label, bold, SIZE * 0.85f);
        write(value, regular, SIZE);
        y -= SIZE * 0.4f;
    }

    private void newPage() throws IOException {
        PDPage sheet = new PDPage(PAGE);
        document.addPage(sheet);
        page = new PDPageContentStream(document, sheet);
        y = PAGE.getHeight() - MARGIN;
    }

    private void footers(String text) throws IOException {
        int pages = document.getNumberOfPages();
        for (int i = 0; i < pages; i++) {
            try (PDPageContentStream footer = new PDPageContentStream(document, document.getPage(i), AppendMode.APPEND, true, true)) {
                footer.beginText();
                footer.setFont(regular, 8);
                footer.newLineAtOffset(MARGIN, MARGIN / 2);
                footer.showText(text + " - page " + (i + 1) + "/" + pages);
                footer.endText();
            }
        }
    }

    private void write(String text, PDFont font, float size) throws IOException {
        for (String paragraph : text.strip().split("\\R")) {
            String line = "";
            for (String word : words(paragraph, font, size)) {
                String longer = line.isEmpty() ? word : line + " " + word;
                if (!line.isEmpty() && width(longer, font, size) > textWidth()) {
                    show(line, font, size);
                    longer = word;
                }
                line = longer;
            }
            show(line, font, size);
        }
    }

    /** A word longer than a line is cut into pieces. */
    private static List<String> words(String paragraph, PDFont font, float size) throws IOException {
        List<String> words = new ArrayList<>();
        for (String word : paragraph.replaceAll("[\\s\\u00A0\\u202F]+", " ").strip().split(" ")) {
            int start = 0;
            // Grown from the start: a very long text without spaces must not take seconds.
            for (int end = 1; end <= word.length(); end++) {
                if (end - start > 1 && width(word.substring(start, end), font, size) > textWidth()) {
                    words.add(word.substring(start, end - 1));
                    start = end - 1;
                }
            }
            words.add(word.substring(start));
        }
        return words;
    }

    private void show(String line, PDFont font, float size) throws IOException {
        if (y - size * LEADING < MARGIN) {
            page.close();
            newPage();
        }
        y -= size * LEADING;
        page.beginText();
        page.setFont(font, size);
        page.newLineAtOffset(MARGIN, y);
        page.showText(line);
        page.endText();
    }

    private static float textWidth() {
        return PAGE.getWidth() - 2 * MARGIN;
    }

    private static float width(String text, PDFont font, float size) throws IOException {
        return font.getStringWidth(text) / 1000 * size;
    }
}
