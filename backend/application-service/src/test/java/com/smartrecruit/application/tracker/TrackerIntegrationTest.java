package com.smartrecruit.application.tracker;

import com.jayway.jsonpath.JsonPath;
import com.smartrecruit.application.offer.HiringDocumentRepository;
import com.smartrecruit.application.security.InternalIdentityVerifier;
import com.smartrecruit.application.support.ApiTestSupport;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.mock.web.MockMultipartFile;

import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.List;
import java.util.UUID;
import java.util.stream.IntStream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.nullValue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** Applications made on other sites: the offer and its status (BE-TRACK-01), notes (02), dates (03). */
class TrackerIntegrationTest extends ApiTestSupport {

    private static final String URL = "/api/v1/applications/tracked";
    private static final String OFFER = """
            {"title":" Développeur Java ","company":"Vermeg","location":"Tunis","contractType":"CDI","workMode":"HYBRID",
            "salary":"3 000 DT","source":"LinkedIn","url":"https://www.linkedin.com/jobs/view/1?a=1&region=tn",
            "description":"Java et Spring Boot","skills":["Java","Spring Boot","Java"],"deadline":"2027-01-31"%s}""";

    @Autowired
    private TrackedApplicationRepository tracked;

    @Autowired
    private TrackerReminders reminders;

    @Autowired
    private HiringDocumentRepository files;

    private final UUID candidate = UUID.randomUUID();
    private final UUID other = UUID.randomUUID();

    @BeforeEach
    void clean() {
        tracked.deleteAll();
        files.deleteAll();
    }

    private String create(String extra) throws Exception {
        return JsonPath.read(call(post(URL), candidate, "CANDIDATE", OFFER.formatted(extra)).andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString(), "$.id");
    }

    private static TrackedApplication row(UUID owner, int notes, int events) {
        Instant now = Instant.now();
        return TrackedApplication.builder().id(UUID.randomUUID()).candidateId(owner).title("Offre").skills(List.of())
                .status(TrackedApplication.Status.TO_APPLY).statusHistory(List.of())
                .notes(IntStream.range(0, notes).mapToObj(i -> new TrackedApplication.Note(UUID.randomUUID(), "n", now, now)).toList())
                .events(IntStream.range(0, events).mapToObj(i -> new TrackedApplication.Event(UUID.randomUUID(),
                        TrackedApplication.EventType.OTHER, "d", now, 30, null, null)).toList())
                .createdAt(now).updatedAt(now).build();
    }

    @Test
    void theCandidateKeepsAnOfferThenCorrectsIt() throws Exception {
        String id = create("");
        call(get(URL + "/" + id), candidate, "CANDIDATE", null).andExpect(status().isOk())
                .andExpect(jsonPath("$.title").value("Développeur Java")).andExpect(jsonPath("$.status").value("TO_APPLY"))
                .andExpect(jsonPath("$.appliedOn").value(nullValue())).andExpect(jsonPath("$.skills.length()").value(2))
                .andExpect(jsonPath("$.url").value("https://www.linkedin.com/jobs/view/1?a=1&region=tn"))
                .andExpect(jsonPath("$.statusHistory.length()").value(1));
        call(put(URL + "/" + id), candidate, "CANDIDATE", "{\"title\":\"Lead Java\",\"company\":\" \",\"status\":\"OFFER\"}")
                .andExpect(status().isOk()).andExpect(jsonPath("$.title").value("Lead Java"))
                .andExpect(jsonPath("$.company").value(nullValue())).andExpect(jsonPath("$.status").value("TO_APPLY"));
        call(get(URL), candidate, "CANDIDATE", null).andExpect(jsonPath("$.length()").value(1))
                .andExpect(jsonPath("$[0].description").doesNotExist()).andExpect(jsonPath("$[0].notesCount").value(0));

        call(delete(URL + "/" + id), candidate, "CANDIDATE", null).andExpect(status().isNoContent());
        call(get(URL + "/" + id), candidate, "CANDIDATE", null).andExpect(status().isNotFound());
    }

    @Test
    void theStatusMovesFreelyAndDatesTheApplication() throws Exception {
        String today = LocalDate.now(ZoneOffset.UTC).toString();
        String id = create("");
        call(patch(URL + "/" + id + "/status"), candidate, "CANDIDATE", "{\"status\":\"WITHDRAWN\"}")
                .andExpect(jsonPath("$.appliedOn").value(nullValue()));
        call(patch(URL + "/" + id + "/status"), candidate, "CANDIDATE", "{\"status\":\"APPLIED\"}").andExpect(status().isOk())
                .andExpect(jsonPath("$.appliedOn").value(today));
        call(patch(URL + "/" + id + "/status"), candidate, "CANDIDATE", "{\"status\":\"APPLIED\"}")
                .andExpect(jsonPath("$.statusHistory.length()").value(3));
        call(patch(URL + "/" + id + "/status"), candidate, "CANDIDATE", "{\"status\":\"TO_APPLY\"}").andExpect(status().isOk());

        String sent = create(",\"status\":\"INTERVIEW\",\"appliedOn\":\"2026-11-02\"");
        call(get(URL + "/" + sent), candidate, "CANDIDATE", null).andExpect(jsonPath("$.status").value("INTERVIEW"))
                .andExpect(jsonPath("$.appliedOn").value("2026-11-02"));
    }

    @Test
    void notesAreWrittenCorrectedAndDeleted() throws Exception {
        String notes = URL + "/" + create("") + "/notes";
        String body = call(post(notes), candidate, "CANDIDATE", "{\"text\":\"Appeler Sonia\"}").andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString();
        String note = JsonPath.read(body, "$.notes[0].id");
        call(post(notes), candidate, "CANDIDATE", "{\"text\":\"Salaire à négocier\"}").andExpect(jsonPath("$.notes.length()").value(2));
        call(put(notes + "/" + note), candidate, "CANDIDATE", "{\"text\":\"Rappeler Sonia\"}").andExpect(status().isOk())
                .andExpect(jsonPath("$.notes[0].text").value("Rappeler Sonia"))
                .andExpect(jsonPath("$.notes[1].text").value("Salaire à négocier"));
        call(put(notes + "/" + UUID.randomUUID()), candidate, "CANDIDATE", "{\"text\":\"x\"}").andExpect(status().isNotFound());
        call(post(notes), candidate, "CANDIDATE", "{\"text\":\" \"}").andExpect(status().isBadRequest());
        call(delete(notes + "/" + note), candidate, "CANDIDATE", null).andExpect(status().isOk())
                .andExpect(jsonPath("$.notes.length()").value(1));
    }

    @Test
    void datesAreKeptInOrder() throws Exception {
        String events = URL + "/" + create("") + "/events";
        String event = "{\"type\":\"%s\",\"title\":\"%s\",\"startsAt\":\"%s\",\"durationMinutes\":45,\"location\":\"https://meet.test/a\"}";
        String body = call(post(events), candidate, "CANDIDATE", event.formatted("INTERVIEW", "Entretien RH", "2027-01-12T09:00:00Z"))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString();
        String interview = JsonPath.read(body, "$.events[0].id");
        call(post(events), candidate, "CANDIDATE", event.formatted("FOLLOW_UP", "Relancer", "2027-01-05T08:00:00Z"))
                .andExpect(jsonPath("$.events[0].title").value("Relancer")).andExpect(jsonPath("$.events[1].title").value("Entretien RH"));
        call(put(events + "/" + interview), candidate, "CANDIDATE", event.formatted("INTERVIEW", "Entretien avancé", "2027-01-04T09:00:00Z"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.events[0].title").value("Entretien avancé"));
        call(put(events + "/" + UUID.randomUUID()), candidate, "CANDIDATE", event.formatted("OTHER", "x", "2027-01-04T09:00:00Z"))
                .andExpect(status().isNotFound());
        call(post(events), candidate, "CANDIDATE", "{\"type\":\"OTHER\",\"title\":\"x\",\"startsAt\":\"2027-01-04T09:00:00Z\",\"durationMinutes\":0}")
                .andExpect(status().isBadRequest());
        call(get(URL), candidate, "CANDIDATE", null).andExpect(jsonPath("$[0].events.length()").value(2));
        call(delete(events + "/" + interview), candidate, "CANDIDATE", null).andExpect(jsonPath("$.events.length()").value(1));
    }

    @Test
    void aLetterIsKeptWithTheOffer() throws Exception {
        String letter = URL + "/" + create("") + "/cover-letter";
        call(put(letter), candidate, "CANDIDATE", "{\"text\":\"Madame, Monsieur,\"}").andExpect(status().isOk())
                .andExpect(jsonPath("$.coverLetter").value("Madame, Monsieur,"));
        call(put(letter), candidate, "CANDIDATE", "{\"text\":\" \"}").andExpect(jsonPath("$.coverLetter").value(nullValue()));
        call(put(letter), other, "CANDIDATE", "{\"text\":\"x\"}").andExpect(status().isNotFound());
        call(put(letter), candidate, "CANDIDATE", "{\"text\":\"" + "x".repeat(5001) + "\"}").andExpect(status().isBadRequest());
    }

    @Test
    void aDateRemindsTheCandidateOnce() throws Exception {
        Instant soon = Instant.now().plusSeconds(3600);
        String id = create("");
        call(post(URL + "/" + id + "/events"), candidate, "CANDIDATE", """
                {"type":"INTERVIEW","title":"Entretien RH","startsAt":"%s","durationMinutes":45,"remindBefore":30}""".formatted(soon))
                .andExpect(status().isCreated()).andExpect(jsonPath("$.events[0].remindBefore").value(30));
        TrackedApplication kept = tracked.findById(UUID.fromString(id)).orElseThrow();
        assertThat(kept.getNextReminderAt()).isBetween(soon.minusSeconds(1801), soon.minusSeconds(1800));
        reminders.send();
        assertThat(notifications.findAll()).isEmpty();
        // Half an hour later, seen from the database.
        Instant due = Instant.now().minusSeconds(60);
        kept.setEvents(List.of(new TrackedApplication.Event(UUID.randomUUID(), TrackedApplication.EventType.INTERVIEW, "Entretien RH",
                due.plusSeconds(1800), 45, null, 30)));
        kept.setNextReminderAt(due.minusSeconds(1));
        tracked.save(kept);
        reminders.send();
        reminders.send();
        assertThat(notifications.findAll()).singleElement().satisfies(sent -> {
            assertThat(sent.getUserId()).isEqualTo(candidate);
            assertThat(sent.getType()).isEqualTo("TRACKED_REMINDER");
            assertThat(sent.getMessage()).startsWith("Entretien RH, ").endsWith("pour l'offre « Développeur Java » chez Vermeg");
            assertThat(sent.getLink()).isEqualTo("/candidate/tracker/" + id);
        });
        call(post(URL + "/" + id + "/events"), candidate, "CANDIDATE",
                "{\"type\":\"OTHER\",\"title\":\"x\",\"startsAt\":\"2027-01-04T09:00:00Z\",\"durationMinutes\":30,\"remindBefore\":-1}")
                .andExpect(status().isBadRequest());
    }

    @Test
    void aDangerousAddressOrAMissingTitleIsRefused() throws Exception {
        for (String body : List.of("{\"title\":\" \"}", "{\"title\":\"a\",\"url\":\"javascript:alert(1)\"}",
                "{\"title\":\"a\",\"url\":\"data:text/html,x\"}", "{\"title\":\"a\",\"status\":\"LOST\"}")) {
            call(post(URL), candidate, "CANDIDATE", body).andExpect(status().isBadRequest());
        }
    }

    @Test
    void nobodyElseReadsOrChangesIt() throws Exception {
        String one = URL + "/" + create("");
        call(get(one), other, "CANDIDATE", null).andExpect(status().isNotFound());
        call(put(one), other, "CANDIDATE", OFFER.formatted("")).andExpect(status().isNotFound());
        call(delete(one), other, "CANDIDATE", null).andExpect(status().isNotFound());
        call(post(one + "/notes"), other, "CANDIDATE", "{\"text\":\"x\"}").andExpect(status().isNotFound());
        call(get(URL), other, "CANDIDATE", null).andExpect(jsonPath("$.length()").value(0));
        for (String role : List.of("RECRUITER", "ADMIN")) {
            call(get(one), candidate, role, null).andExpect(status().isForbidden());
            call(get(URL), candidate, role, null).andExpect(status().isForbidden());
        }
    }

    @Test
    void thereIsALimitToWhatIsKept() throws Exception {
        TrackedApplication full = tracked.save(row(candidate, TrackerService.MAX_NOTES, TrackerService.MAX_EVENTS));
        call(post(URL + "/" + full.getId() + "/notes"), candidate, "CANDIDATE", "{\"text\":\"x\"}").andExpect(status().isConflict());
        call(post(URL + "/" + full.getId() + "/events"), candidate, "CANDIDATE",
                "{\"type\":\"OTHER\",\"title\":\"x\",\"startsAt\":\"2027-01-04T09:00:00Z\",\"durationMinutes\":30}").andExpect(status().isConflict());
        tracked.saveAll(IntStream.range(1, TrackerService.MAX_TRACKED).mapToObj(i -> row(candidate, 0, 0)).toList());
        call(post(URL), candidate, "CANDIDATE", OFFER.formatted("")).andExpect(status().isConflict());
        call(post(URL), other, "CANDIDATE", OFFER.formatted("")).andExpect(status().isCreated());
    }

    @Test
    void theCvAndTheOfferReceivedAreKept() throws Exception {
        String one = URL + "/" + create(",\"status\":\"OFFER\"");
        call(put(one + "/cv"), candidate, "CANDIDATE",
                "{\"template\":\"moderne\",\"headline\":\" Développeuse Java \",\"about\":\"\",\"skills\":[\"Java\",\"Java\",\"SQL\"]}")
                .andExpect(status().isOk()).andExpect(jsonPath("$.adaptedCv.headline").value("Développeuse Java"))
                .andExpect(jsonPath("$.adaptedCv.about").value(nullValue())).andExpect(jsonPath("$.adaptedCv.skills.length()").value(2));
        call(put(one + "/cv"), candidate, "CANDIDATE", "{\"template\":\"baroque\",\"skills\":[]}").andExpect(status().isBadRequest());

        LocalDate answerBy = LocalDate.now(ZoneOffset.UTC).plusDays(5);
        call(put(one + "/offer"), candidate, "CANDIDATE", "{\"monthlySalary\":3200,\"remoteDays\":2,\"answerBy\":\"" + answerBy + "\"}")
                .andExpect(status().isOk()).andExpect(jsonPath("$.receivedOffer.monthlySalary").value(3200));
        assertThat(tracked.findAll().getFirst().getNextReminderAt()).isEqualTo(answerBy.minusDays(1) + "T08:00:00Z");
        call(get(URL), candidate, "CANDIDATE", null).andExpect(jsonPath("$[0].receivedOffer.remoteDays").value(2));
        call(put(one + "/offer"), candidate, "CANDIDATE", "{\"remoteDays\":9}").andExpect(status().isBadRequest());
        call(put(one + "/offer"), candidate, "CANDIDATE", "{\"benefits\":\" \"}").andExpect(jsonPath("$.receivedOffer").value(nullValue()));
    }

    @Test
    void contactsAreKeptWithTheOffer() throws Exception {
        String contacts = URL + "/" + create("") + "/contacts";
        String body = call(post(contacts), candidate, "CANDIDATE", "{\"name\":\"Sonia\",\"role\":\"RH\",\"email\":\"sonia@example.com\",\"phone\":\"+216 20 000 000\"}")
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString();
        String contact = contacts + "/" + JsonPath.read(body, "$.contacts[0].id");
        call(put(contact), candidate, "CANDIDATE", "{\"name\":\"Sonia B.\"}").andExpect(jsonPath("$.contacts[0].name").value("Sonia B."))
                .andExpect(jsonPath("$.contacts[0].email").value(nullValue()));
        for (String wrong : List.of("{\"name\":\" \"}", "{\"name\":\"a\",\"email\":\"x\"}", "{\"name\":\"a\",\"phone\":\"appelle\"}")) {
            call(post(contacts), candidate, "CANDIDATE", wrong).andExpect(status().isBadRequest());
        }
        call(put(contacts + "/" + UUID.randomUUID()), candidate, "CANDIDATE", "{\"name\":\"x\"}").andExpect(status().isNotFound());
        call(delete(contact), candidate, "CANDIDATE", null).andExpect(jsonPath("$.contacts.length()").value(0));
    }

    private String attach(String documents, String content, int expected) throws Exception {
        long now = Instant.now().getEpochSecond();
        return mockMvc.perform(multipart(documents).file(new MockMultipartFile("file", "CV Vermeg.pdf", "application/pdf",
                        content.getBytes(StandardCharsets.US_ASCII))).param("type", "CV")
                        .header(InternalIdentityVerifier.USER_ID, candidate.toString()).header(InternalIdentityVerifier.USER_ROLE, "CANDIDATE")
                        .header(InternalIdentityVerifier.TIMESTAMP, Long.toString(now))
                        .header(InternalIdentityVerifier.SIGNATURE, verifier.sign(candidate.toString(), "CANDIDATE", now)))
                .andExpect(status().is(expected)).andReturn().getResponse().getContentAsString();
    }

    @Test
    void whatWasSentIsKeptAsItWas() throws Exception {
        String one = URL + "/" + create("");
        String documents = one + "/documents";
        String file = documents + "/" + JsonPath.read(attach(documents, "%PDF-1.7 CV", 201), "$.documents[0].id");
        attach(documents, "<html>", 400);
        assertThat(new String(files.findAll().getFirst().getContent(), StandardCharsets.ISO_8859_1)).doesNotContain("%PDF");
        call(get(file), candidate, "CANDIDATE", null).andExpect(status().isOk()).andExpect(content().string("%PDF-1.7 CV"))
                .andExpect(header().string("Content-Disposition", containsString("CV%20Vermeg.pdf")));
        call(get(file), other, "CANDIDATE", null).andExpect(status().isNotFound());

        call(post(documents + "/letter"), candidate, "CANDIDATE", null).andExpect(status().isConflict());
        call(put(one + "/cover-letter"), candidate, "CANDIDATE", "{\"text\":\"Madame\"}").andExpect(status().isOk());
        call(post(documents + "/letter"), candidate, "CANDIDATE", null).andExpect(status().isCreated());
        call(put(one + "/cover-letter"), candidate, "CANDIDATE", "{\"text\":\"Monsieur\"}")
                .andExpect(jsonPath("$.documents[1].text").value("Madame"));

        call(delete(file), candidate, "CANDIDATE", null).andExpect(jsonPath("$.documents.length()").value(1));
        assertThat(files.findAll()).isEmpty();
        attach(documents, "%PDF-1.7 CV", 201);
        call(delete(one), candidate, "CANDIDATE", null).andExpect(status().isNoContent());
        assertThat(files.findAll()).isEmpty();
    }

    @Test
    void itIsExportedAndErasedWithTheAccount() throws Exception {
        create("");
        tracked.save(row(other, 0, 0));
        UUID service = new UUID(0, 0);
        call(get("/internal/v1/candidates/" + candidate + "/export"), service, "SERVICE", null).andExpect(status().isOk())
                .andExpect(jsonPath("$.trackedApplications[0].description").value("Java et Spring Boot"));
        call(delete("/internal/v1/candidates/" + candidate + "/data"), service, "SERVICE", null).andExpect(status().isNoContent());
        assertThat(tracked.findAll()).singleElement().satisfies(left -> assertThat(left.getCandidateId()).isEqualTo(other));
    }
}
