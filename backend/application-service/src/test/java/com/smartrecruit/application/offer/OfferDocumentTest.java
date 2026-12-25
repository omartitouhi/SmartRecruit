package com.smartrecruit.application.offer;

import com.smartrecruit.application.exception.ApiException;
import org.apache.pdfbox.Loader;
import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.text.PDFTextStripper;
import org.junit.jupiter.api.Test;

import java.time.Instant;
import java.time.LocalDate;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** BE-OFFER-01 and BE-OFFER-03 — filled letter, PDF, accepted files. */
class OfferDocumentTest {

    private static final LocalDate START = LocalDate.of(2027, 2, 1);
    private final OfferTerms terms = new OfferTerms("Data analyst", OfferTerms.Contract.CDD, 3500, START, START.plusMonths(6), 1, "Sfax",
            "Tickets restaurant, 2 jours de télétravail", START.minusDays(20));

    @Test
    void everyFieldIsFilled() {
        String text = OfferText.complete("{candidat}/{entreprise}/{poste}/{contrat}/{debut}/{fin}/{essai}/{lieu}/{avantages}/{reponse} { a }",
                terms, "Aïcha", "Acme");
        assertThat(text).isEqualTo("Aïcha/Acme/Data analyst/contrat à durée déterminée (CDD)/1er février 2027/1er août 2027/1 mois/Sfax/"
                + "Tickets restaurant, 2 jours de télétravail/12 janvier 2027 { a }");
    }

    @Test
    void aLongLetterIsSplitIntoPages() throws Exception {
        String text = "Paragraphe avec l'accent é, œ et €.\n\n".repeat(100) + "x".repeat(300);
        OfferLetter.Sent sent = new OfferLetter.Sent(2, terms, text, Instant.now(), UUID.randomUUID(), "Olfa", "Acme", "Aïcha");
        byte[] pdf = OfferPdf.write(UUID.randomUUID(), sent,
                new OfferPdf.Signature("Aïcha", "a@example.com", UUID.randomUUID(), Instant.now(), Instant.now(), "abc"));
        try (PDDocument document = Loader.loadPDF(pdf)) {
            assertThat(document.getNumberOfPages()).isGreaterThan(4);
            String read = new PDFTextStripper().getText(document);
            assertThat(read).contains("œ et €", "1er août 2027", "Document signé électroniquement", "version 2");
            assertThat(read.chars().filter(c -> c == 'x').count()).isGreaterThanOrEqualTo(300);
        }
    }

    @Test
    void filesAreRecognisedByTheirContent() {
        assertThat(HiringDocuments.accept(new byte[]{(byte) 0x89, 'P', 'N', 'G', '\r', '\n', 0x1A, '\n'}).extension()).isEqualTo(".png");
        assertThat(HiringDocuments.accept(new byte[]{(byte) 0xFF, (byte) 0xD8, (byte) 0xFF, 0}).extension()).isEqualTo(".jpg");
        assertThat(HiringDocuments.accept("%PDF-1.4".getBytes()).extension()).isEqualTo(".pdf");
        assertThatThrownBy(() -> HiringDocuments.accept("<svg>".getBytes())).isInstanceOf(ApiException.class);
    }
}
