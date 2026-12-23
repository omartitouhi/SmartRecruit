package com.smartrecruit.user.service;

import com.smartrecruit.user.exception.ApiException;
import com.smartrecruit.user.model.CandidateLanguage;
import com.smartrecruit.user.model.CandidateProfile;
import com.smartrecruit.user.model.CandidateSkill;
import com.smartrecruit.user.model.Certification;
import com.smartrecruit.user.model.Education;
import com.smartrecruit.user.model.Experience;
import com.smartrecruit.user.model.LanguageLevel;
import com.smartrecruit.user.repository.CandidateProfileRepository;
import org.apache.pdfbox.Loader;
import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.text.PDFTextStripper;
import org.apache.pdfbox.text.TextPosition;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.http.HttpStatus;

import java.io.IOException;
import java.time.Duration;
import java.time.LocalDate;
import java.time.YearMonth;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import java.util.stream.IntStream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.junit.jupiter.api.Assertions.assertTimeout;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/** BE-USER-08: the PDF is read back, to check what a recruiter would see. */
class ResumePdfServiceTest {

    private static final float A4_WIDTH = 595.28f;

    private final CandidateProfileRepository profiles = mock(CandidateProfileRepository.class);
    private final ResumePdfService service = new ResumePdfService(profiles);

    private static CandidateProfile.CandidateProfileBuilder candidate() {
        return CandidateProfile.builder().id(UUID.randomUUID()).firstName("Zoé").lastName("Ben Salah").email("zoe@example.com");
    }

    private PDDocument pdf(CandidateProfile profile, String template) throws IOException {
        when(profiles.findById(profile.getId())).thenReturn(Optional.of(profile));
        return Loader.loadPDF(service.generate(profile.getId(), template));
    }

    private String textOf(CandidateProfile profile, String template) throws IOException {
        try (PDDocument document = pdf(profile, template)) {
            return new PDFTextStripper().getText(document).replaceAll("\\R", "\n");
        }
    }

    @ParameterizedTest
    @ValueSource(strings = {"classique", "moderne", "compact"})
    void everyTemplatePrintsTheWholeProfile(String template) throws IOException {
        CandidateProfile profile = candidate().phone("+216 20 123 456").location("Tunis").headline("Développeuse Java")
                .about("J’aime les API.\nEt le café à 2 €.")
                .experiences(List.of(
                        new Experience("Développeuse", "Acme", YearMonth.of(2022, 1), null, "APIs REST"),
                        new Experience("Stagiaire", " ", YearMonth.of(2021, 2), YearMonth.of(2021, 7), null),
                        new Experience("Bénévole", "Croissant-Rouge", null, YearMonth.of(2019, 5), null),
                        new Experience("Tutrice", null, null, null, null)))
                .education(List.of(new Education("Master", "ESPRIT", 2025), new Education("Licence", "FST", null)))
                .skills(List.of(CandidateSkill.of("Java"), CandidateSkill.of("Docker")))
                .languages(List.of(new CandidateLanguage("Arabe", LanguageLevel.NATIVE),
                        new CandidateLanguage("Anglais", LanguageLevel.C1), CandidateLanguage.of("Italien")))
                .certifications(List.of(new Certification("CKA", "CNCF", LocalDate.of(2024, 3, 9), null, null),
                        new Certification("PSM I", "Scrum.org", null, null, null)))
                .softSkills(List.of("Écoute")).interests(List.of("Échecs", "Randonnée")).build();

        assertThat(textOf(profile, template).lines().map(String::strip)).containsSubsequence(
                "Zoé Ben Salah", "Développeuse Java", "zoe@example.com | +216 20 123 456 | Tunis",
                "Profil", "J’aime les API.", "Et le café à 2 €.",
                "Expérience", "Développeuse, Acme (01/2022 - aujourd'hui)", "APIs REST", "Stagiaire (02/2021 - 07/2021)",
                "Bénévole, Croissant-Rouge (05/2019)", "Tutrice",
                "Formation", "Master, ESPRIT (2025)", "Licence, FST",
                "Compétences", "Java, Docker",
                "Langues", "Arabe (langue maternelle), Anglais (C1), Italien",
                "Certifications", "CKA, CNCF (03/2024)", "PSM I, Scrum.org",
                "Qualités", "Écoute", "Centres d'intérêt", "Échecs, Randonnée");
    }

    @Test
    void emptySectionsAreLeftOut() throws IOException {
        assertThat(textOf(candidate().about("  ").build(), "classique").lines().map(String::strip).filter(line -> !line.isEmpty()))
                .containsExactly("Zoé Ben Salah", "zoe@example.com");
    }

    @Test
    void aLongProfileContinuesOnNewPagesWithoutLosingALine() throws IOException {
        List<Experience> experiences = IntStream.range(0, 60).mapToObj(i ->
                new Experience("Mission" + i + "fin", "Acme", YearMonth.of(2020, 1), null, "Détail" + i + "fin " + "mot ".repeat(60))).toList();
        CandidateProfile profile = candidate().experiences(experiences).build();

        try (PDDocument document = pdf(profile, "classique")) {
            assertThat(document.getNumberOfPages()).isGreaterThan(3);
            String text = new PDFTextStripper().getText(document);
            for (int i = 0; i < 60; i++) {
                assertThat(text).contains("Mission" + i + "fin", "Détail" + i + "fin");
            }
        }
    }

    @ParameterizedTest
    @ValueSource(strings = {"classique", "moderne", "compact"})
    void nothingRunsOutOfThePageEvenWithoutSpaces(String template) throws IOException {
        String address = "https://example.com/" + "abcdefghij".repeat(40);
        CandidateProfile profile = candidate().firstName("W".repeat(120)).headline("M".repeat(120)).about("Voir " + address).build();

        try (PDDocument document = pdf(profile, template)) {
            List<Float> rightEdges = new ArrayList<>();
            StringBuilder printed = new StringBuilder();
            new PDFTextStripper() {
                @Override
                protected void processTextPosition(TextPosition text) {
                    rightEdges.add(text.getXDirAdj() + text.getWidthDirAdj());
                    printed.append(text.getUnicode());
                }
            }.getText(document);
            assertThat(rightEdges).isNotEmpty().allMatch(x -> x < A4_WIDTH);
            assertThat(printed).as("the address is cut into pieces, not shortened").contains(address);
        }
    }

    /** The largest profile the API accepts, in a script written without spaces: the cost must stay linear. */
    @Test
    void longTextsWithoutSpacesStayQuickToPrint() {
        List<Experience> experiences = IntStream.range(0, 50)
                .mapToObj(i -> new Experience("Mission", "Acme", null, null, "語".repeat(2000))).toList();
        CandidateProfile profile = candidate().experiences(experiences).build();
        when(profiles.findById(profile.getId())).thenReturn(Optional.of(profile));

        assertTimeout(Duration.ofSeconds(10), () -> service.generate(profile.getId(), "compact"));
    }

    /** One unsupported character must not make the whole file fail. */
    @Test
    void anyCharacterCanBePrinted() throws IOException {
        assertThat(textOf(candidate().about("Sami سامي 🚀 fin\tici\u00a0là\u0007!").build(), "moderne"))
                .contains("Sami ???? ? fin ici là!");

        for (int start = 0; start < 0x20000; start += 0x1000) {
            StringBuilder all = new StringBuilder();
            IntStream.range(start, start + 0x1000).filter(c -> c < 0xD800 || c > 0xDFFF).forEach(all::appendCodePoint);
            for (String template : start == 0 || start == 0x2000 ? List.of("classique", "moderne") : List.of("compact")) {
                assertThat(textOf(candidate().about("début " + all).build(), template)).contains("début");
            }
        }
    }

    @Test
    void anUnknownTemplateOrAMissingProfileIsRefused() {
        UUID nobody = UUID.randomUUID();
        when(profiles.findById(nobody)).thenReturn(Optional.empty());

        assertThatThrownBy(() -> service.generate(nobody, "baroque")).isInstanceOf(ApiException.class)
                .hasMessageContaining("classique, moderne ou compact").extracting("status").isEqualTo(HttpStatus.BAD_REQUEST);
        assertThatThrownBy(() -> service.generate(nobody, "moderne")).isInstanceOf(ApiException.class)
                .extracting("status").isEqualTo(HttpStatus.NOT_FOUND);
    }
}
