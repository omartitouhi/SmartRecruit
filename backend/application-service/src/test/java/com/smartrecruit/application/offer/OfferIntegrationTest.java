package com.smartrecruit.application.offer;

import com.jayway.jsonpath.JsonPath;
import com.smartrecruit.application.model.Application;
import com.smartrecruit.application.model.ApplicationStatus;
import com.smartrecruit.application.security.InternalIdentityVerifier;
import com.smartrecruit.application.support.ApiTestSupport;
import com.smartrecruit.application.support.FakeServices;
import org.apache.pdfbox.Loader;
import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.text.PDFTextStripper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.web.servlet.ResultActions;

import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;
import static org.hamcrest.Matchers.contains;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.hasItem;
import static org.hamcrest.Matchers.not;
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

/** BE-OFFER-01 to 04 — offer letters, their signature, the checklist of the first day. */
class OfferIntegrationTest extends ApiTestSupport {

    private static final String AUDIT = "POST /internal/v1/audit-events";
    private static final String BASE = "/api/v1/applications";
    private static final String LETTERS = BASE + "/offer-letters";
    private static final String LETTER = "Bonjour {candidat},\\n\\n{entreprise} vous propose le poste de {poste} en {contrat}, à {lieu}, "
            + "dès le {debut}, pour {salaire}. Réponse avant le {reponse}.";
    private static final byte[] PDF = "%PDF-1.7 une pièce d'identité".getBytes(StandardCharsets.UTF_8);

    @Autowired
    private OfferLetterRepository letters;
    @Autowired
    private OfferTemplateRepository templates;
    @Autowired
    private OnboardingTemplateRepository checklists;
    @Autowired
    private OnboardingRepository onboardings;
    @Autowired
    private OnboardingItemRepository items;
    @Autowired
    private HiringDocumentRepository documents;

    private final LocalDate today = LocalDate.now(ZoneOffset.UTC);
    private final LocalDate start = today.plusDays(30);
    private final UUID companyId = UUID.randomUUID();
    private final UUID ownerId = UUID.randomUUID();
    private final UUID memberId = UUID.randomUUID();
    private final UUID colleagueId = UUID.randomUUID();
    private final UUID strangerId = UUID.randomUUID();
    private final UUID candidateId = UUID.randomUUID();
    private UUID applicationId;

    @BeforeEach
    void setUp() {
        documents.deleteAll();
        items.deleteAll();
        onboardings.deleteAll();
        letters.deleteAll();
        checklists.deleteAll();
        templates.deleteAll();
        FakeServices.on(AUDIT, 201, "");
        stubMembership(ownerId, companyId, "OWNER");
        stubMembership(memberId, companyId, "MEMBER");
        stubMembership(colleagueId, companyId, "MEMBER");
        stubMembership(strangerId, UUID.randomUUID(), "OWNER");
        stubMembers(companyId, ownerId, memberId, colleagueId);
        FakeServices.on("GET /internal/v1/companies/" + companyId + "/owners", 200, "[\"" + ownerId + "\"]");
        FakeServices.on("GET /api/v1/users/recruiters/" + ownerId, 200, "{\"firstName\":\"Olfa\",\"lastName\":\"Ben Ali\",\"jobTitle\":\"DRH\"}");
        stubName(candidateId, "Sami", "Trabelsi");
        stubAccount(candidateId, "sami@example.com", "ACTIVE");
        applicationId = application(ApplicationStatus.ACCEPTED);
    }

    private UUID application(ApplicationStatus status) {
        return applications.save(Application.builder().id(UUID.randomUUID()).candidateId(candidateId).companyId(companyId)
                .jobId(UUID.randomUUID()).status(status).appliedAt(Instant.now()).statusHistory(List.of()).build()).getId();
    }

    private String terms(int salary, LocalDate answerBy) {
        return ("{\"jobTitle\":\"Développeuse Java\",\"contractType\":\"CDI\",\"salary\":%d,\"startDate\":\"%s\",\"location\":\"Tunis\","
                + "\"answerBy\":\"%s\"}").formatted(salary, start, answerBy);
    }

    private String body(int salary) {
        return "{\"applicationId\":\"%s\",\"terms\":%s,\"content\":\"%s\"}".formatted(applicationId, terms(salary, today.plusDays(7)), LETTER);
    }

    private ResultActions act(UUID recruiter, String id, String action, String json) throws Exception {
        return call(post(LETTERS + "/" + id + "/" + action), recruiter, "RECRUITER", json);
    }

    private ResultActions answer(String id, String action, String json) throws Exception {
        return call(post(LETTERS + "/" + id + "/" + action), candidateId, "CANDIDATE", json);
    }

    private static String id(ResultActions created) throws Exception {
        return JsonPath.read(created.andExpect(status().isCreated()).andReturn().getResponse().getContentAsString(), "$.id");
    }

    private String draft(UUID recruiter) throws Exception {
        return id(call(post(LETTERS), recruiter, "RECRUITER", body(3500)));
    }

    private String sent() throws Exception {
        String id = draft(ownerId);
        act(ownerId, id, "submission", "{\"revision\":1}").andExpect(status().isOk()).andExpect(jsonPath("$.status").value("SENT"));
        return id;
    }

    private String signed() throws Exception {
        String id = sent();
        answer(id, "acceptance", "{\"revision\":1}").andExpect(status().isOk());
        answer(id, "signature", signature(1)).andExpect(status().isOk());
        return id;
    }

    private static String signature(int revision) {
        return "{\"revision\":%d,\"fullName\":\"Sami Trabelsi\",\"consent\":true}".formatted(revision);
    }

    private ResultActions mine() throws Exception {
        return call(get(LETTERS + "/me"), candidateId, "CANDIDATE", null);
    }

    private static String pdfText(ResultActions result) throws Exception {
        byte[] pdf = result.andExpect(status().isOk()).andExpect(content().contentType("application/pdf")).andReturn().getResponse()
                .getContentAsByteArray();
        try (PDDocument document = Loader.loadPDF(pdf)) {
            return new PDFTextStripper().getText(document).replaceAll("\\s+", " ");
        }
    }

    private String item(String title) {
        return items.findAll().stream().filter(item -> item.getTitle().equals(title)).findFirst().orElseThrow().getId().toString();
    }

    private ResultActions upload(UUID candidate, String item, String name, byte[] file) throws Exception {
        long now = Instant.now().getEpochSecond();
        return mockMvc.perform(multipart(BASE + "/onboarding-items/" + item + "/file")
                .file(new MockMultipartFile("file", name, "application/pdf", file))
                .header(InternalIdentityVerifier.USER_ID, candidate.toString()).header(InternalIdentityVerifier.USER_ROLE, "CANDIDATE")
                .header(InternalIdentityVerifier.TIMESTAMP, Long.toString(now))
                .header(InternalIdentityVerifier.SIGNATURE, verifier.sign(candidate.toString(), "CANDIDATE", now)));
    }

    @Test
    void aMembersLetterIsApprovedByAnOwnerThenNegotiatedAndSigned() throws Exception {
        String id = draft(memberId);
        mine().andExpect(jsonPath("$.length()").value(0));
        answer(id, "acceptance", "{\"revision\":1}").andExpect(status().isNotFound());

        act(memberId, id, "submission", "{\"revision\":1}").andExpect(jsonPath("$.status").value("PENDING_APPROVAL"));
        mine().andExpect(jsonPath("$.length()").value(0));
        await().untilAsserted(() -> assertThat(notifications.findAll()).filteredOn(n -> n.getUserId().equals(ownerId)).hasSize(1));
        act(memberId, id, "approval", "{\"revision\":1,\"approved\":true}").andExpect(status().isForbidden());
        act(ownerId, id, "approval", "{\"revision\":1,\"approved\":false}").andExpect(status().isBadRequest());
        act(ownerId, id, "approval", "{\"revision\":1,\"approved\":false,\"message\":\"Salaire trop bas\"}")
                .andExpect(jsonPath("$.status").value("DRAFT")).andExpect(jsonPath("$.history[1].message").value("Salaire trop bas"));

        call(put(LETTERS + "/" + id), memberId, "RECRUITER", body(3800)).andExpect(jsonPath("$.revision").value(2));
        act(memberId, id, "submission", "{\"revision\":1}").andExpect(status().isConflict());
        act(memberId, id, "submission", "{\"revision\":2}").andExpect(status().isOk());
        act(ownerId, id, "approval", "{\"revision\":1,\"approved\":true}").andExpect(status().isConflict());
        act(ownerId, id, "approval", "{\"revision\":2,\"approved\":true}").andExpect(jsonPath("$.status").value("SENT"))
                .andExpect(jsonPath("$.sent.signatory").value("Olfa Ben Ali"));

        mine().andExpect(jsonPath("$[0].status").value("SENT")).andExpect(jsonPath("$[0].terms.salary").value(3800))
                .andExpect(jsonPath("$[0].text", containsString("Bonjour Sami Trabelsi")))
                .andExpect(jsonPath("$[0].history[*].type", contains("SENT")))
                .andExpect(content().string(not(containsString("Salaire trop bas"))))
                .andExpect(content().string(not(containsString(ownerId.toString()))));

        answer(id, "negotiation", "{\"revision\":2,\"message\":\" \"}").andExpect(status().isBadRequest());
        answer(id, "negotiation", "{\"revision\":2,\"message\":\"4200 serait juste\",\"salary\":4200}")
                .andExpect(jsonPath("$.status").value("NEGOTIATING"));
        call(put(LETTERS + "/" + id), memberId, "RECRUITER", body(4000)).andExpect(jsonPath("$.status").value("DRAFT"));
        mine().andExpect(jsonPath("$[0].status").value("REVISING")).andExpect(jsonPath("$[0].terms.salary").value(3800));
        answer(id, "acceptance", "{\"revision\":2}").andExpect(status().isConflict());
        act(ownerId, id, "submission", "{\"revision\":3}").andExpect(jsonPath("$.status").value("SENT"));

        answer(id, "signature", signature(3)).andExpect(status().isConflict()); // accepted first
        answer(id, "acceptance", "{\"revision\":2}").andExpect(status().isConflict());
        answer(id, "acceptance", "{\"revision\":3}").andExpect(jsonPath("$.status").value("ACCEPTED"));
        call(put(LETTERS + "/" + id), memberId, "RECRUITER", body(1000)).andExpect(status().isConflict());
        assertThat(pdfText(call(get(LETTERS + "/" + id + "/pdf"), memberId, "RECRUITER", null)))
                .contains("Copie non signée").doesNotContain("Preuve");

        answer(id, "signature", "{\"revision\":3,\"fullName\":\"Sami Trabelsi\",\"consent\":false}").andExpect(status().isBadRequest());
        answer(id, "signature", "{\"revision\":3,\"fullName\":\"سامي الطرابلسي\",\"consent\":true}").andExpect(status().isBadRequest());
        answer(id, "signature", signature(3)).andExpect(jsonPath("$.status").value("SIGNED"))
                .andExpect(jsonPath("$.signerName").value("Sami Trabelsi"));
        answer(id, "signature", signature(3)).andExpect(status().isConflict());
        answer(id, "refusal", "{}").andExpect(status().isConflict());

        byte[] stored = documents.findById(UUID.fromString(id)).orElseThrow().getContent();
        assertThat(new String(stored, StandardCharsets.ISO_8859_1)).doesNotContain("%PDF");
        ResultActions download = call(get(LETTERS + "/" + id + "/pdf"), candidateId, "CANDIDATE", null);
        assertThat(pdfText(download)).contains("Preuve de signature électronique", "sami@example.com", "Olfa Ben Ali", "4 000 TND");
        assertThat(letters.findById(UUID.fromString(id)).orElseThrow().getDocumentHash())
                .isEqualTo(HiringDocuments.sha256(download.andReturn().getResponse().getContentAsByteArray()));
        call(get(LETTERS + "/" + id + "/pdf"), strangerId, "RECRUITER", null).andExpect(status().isForbidden());
        call(get(LETTERS + "/" + id + "/pdf"), UUID.randomUUID(), "CANDIDATE", null).andExpect(status().isNotFound());
        await().untilAsserted(() -> assertThat(FakeServices.calls(AUDIT)).extracting(FakeServices.Call::body)
                .anyMatch(body -> body.contains("OFFER_LETTER_SENT")).anyMatch(body -> body.contains("OFFER_LETTER_ACCEPTED"))
                .anyMatch(body -> body.contains("OFFER_LETTER_SIGNED")));
    }

    @Test
    void onlyAnAcceptedApplicationHasOneOfferAtATime() throws Exception {
        applicationId = application(ApplicationStatus.INTERVIEW);
        call(post(LETTERS), ownerId, "RECRUITER", body(3500)).andExpect(status().isConflict());
        applicationId = application(ApplicationStatus.ACCEPTED);
        call(post(LETTERS), strangerId, "RECRUITER", body(3500)).andExpect(status().isForbidden());
        call(post(LETTERS), candidateId, "CANDIDATE", body(3500)).andExpect(status().isForbidden());
        String id = sent();
        call(post(LETTERS), ownerId, "RECRUITER", body(3500)).andExpect(status().isConflict());
        call(delete(LETTERS + "/" + id), ownerId, "RECRUITER", null).andExpect(status().isConflict());

        answer(id, "refusal", "{\"message\":\"J'ai accepté un autre poste\"}").andExpect(jsonPath("$.status").value("DECLINED"));
        act(ownerId, id, "withdrawal", "{\"message\":\"Trop tard\"}").andExpect(status().isConflict());
        String next = draft(ownerId);
        act(ownerId, next, "withdrawal", "{\"message\":\"Jamais envoyée\"}").andExpect(status().isConflict());
        call(get(LETTERS + "/" + next + "/pdf"), ownerId, "RECRUITER", null).andExpect(status().isConflict());
        call(delete(LETTERS + "/" + next), ownerId, "RECRUITER", null).andExpect(status().isNoContent());
        call(get(LETTERS + "?applicationId=" + applicationId), memberId, "RECRUITER", null).andExpect(jsonPath("$.length()").value(1))
                .andExpect(jsonPath("$[0].history[1].message").value("J'ai accepté un autre poste"));
        call(get(LETTERS + "?applicationId=" + UUID.randomUUID()), memberId, "RECRUITER", null).andExpect(jsonPath("$.length()").value(0));
        call(get(LETTERS), strangerId, "RECRUITER", null).andExpect(jsonPath("$.length()").value(0));
    }

    @Test
    void theCompanyKeepsItsTermsOrWithdraws() throws Exception {
        String id = sent();
        act(ownerId, id, "reply", "{\"message\":\"Non\"}").andExpect(status().isConflict());
        answer(id, "negotiation", "{\"revision\":1,\"message\":\"Une date plus tardive ?\",\"startDate\":\"%s\"}".formatted(start.plusDays(30)))
                .andExpect(status().isOk());
        act(memberId, id, "reply", "{\"message\":\"La date est fixe\"}").andExpect(jsonPath("$.status").value("SENT"));
        mine().andExpect(jsonPath("$[0].history[2].message").value("La date est fixe"))
                .andExpect(jsonPath("$[0].history[2].actorId").value(nullValue()));
        answer(id, "acceptance", "{\"revision\":1}").andExpect(status().isOk());
        answer(id, "acceptance", "{\"revision\":1}").andExpect(status().isConflict());
        act(memberId, id, "withdrawal", "{\"message\":\"Le poste est supprimé\"}").andExpect(jsonPath("$.status").value("WITHDRAWN"));
        answer(id, "signature", signature(1)).andExpect(status().isConflict());
    }

    @Test
    void aLetterThatCannotBeSentSaysWhy() throws Exception {
        String unknown = "{\"applicationId\":\"%s\",\"terms\":%s,\"content\":\"%s\"}";
        String id = id(call(post(LETTERS), ownerId, "RECRUITER",
                unknown.formatted(applicationId, terms(3500, today.plusDays(7)), "Pour {prime}")));
        act(ownerId, id, "submission", "{\"revision\":1}").andExpect(status().isBadRequest())
                .andExpect(content().string(containsString("{prime}")));
        call(put(LETTERS + "/" + id), ownerId, "RECRUITER", "{\"terms\":%s,\"content\":\"Essai {essai}\"}"
                .formatted(terms(3500, today.plusDays(7)))).andExpect(status().isOk());
        act(ownerId, id, "submission", "{\"revision\":2}").andExpect(status().isBadRequest())
                .andExpect(content().string(containsString("renseigné")));
        call(put(LETTERS + "/" + id), ownerId, "RECRUITER", "{\"terms\":%s,\"content\":\"Bravo 🎉\"}"
                .formatted(terms(3500, today.plusDays(7)))).andExpect(status().isOk());
        act(ownerId, id, "submission", "{\"revision\":3}").andExpect(status().isBadRequest());
        call(put(LETTERS + "/" + id), ownerId, "RECRUITER", "{\"terms\":%s,\"content\":\"Bonjour\"}"
                .formatted(terms(3500, today.minusDays(1)))).andExpect(status().isOk());
        act(ownerId, id, "submission", "{\"revision\":4}").andExpect(status().isConflict());
        call(put(LETTERS + "/" + id), ownerId, "RECRUITER", "{\"terms\":%s,\"content\":\"Bonjour\"}"
                .formatted(terms(3500, start.plusDays(1)))).andExpect(status().isBadRequest());
        call(put(LETTERS + "/" + id), ownerId, "RECRUITER", "{\"terms\":%s,\"content\":\"Bonjour\"}"
                .formatted(terms(3500, start).replace("CDI", "CDD"))).andExpect(status().isBadRequest());

        call(put(LETTERS + "/" + id), ownerId, "RECRUITER", body(3500)).andExpect(status().isOk());
        FakeServices.on("GET /api/v1/users/recruiters/" + ownerId, 404, "{}");
        act(ownerId, id, "submission", "{\"revision\":5}").andExpect(status().isConflict());
        assertThat(letters.findById(UUID.fromString(id)).orElseThrow().getSent()).isNull();
    }

    @Test
    void anExpiredOfferIsNoLongerAccepted() throws Exception {
        String id = sent();
        OfferLetter letter = letters.findById(UUID.fromString(id)).orElseThrow();
        OfferLetter.Sent sent = letter.getSent();
        OfferTerms terms = sent.terms();
        letter.setSent(new OfferLetter.Sent(1, new OfferTerms(terms.jobTitle(), terms.contractType(), terms.salary(), terms.startDate(), null,
                null, terms.location(), null, today.minusDays(1)), sent.text(), sent.at(), sent.by(), sent.signatory(), sent.companyName(),
                sent.candidateName()));
        letters.save(letter);
        mine().andExpect(jsonPath("$[0].expired").value(true));
        answer(id, "acceptance", "{\"revision\":1}").andExpect(status().isConflict());
        answer(id, "refusal", "{}").andExpect(status().isOk());
    }

    @Test
    void templatesAreSharedByTheTeam() throws Exception {
        String path = BASE + "/offer-templates";
        String id = id(call(post(path), memberId, "RECRUITER", "{\"name\":\" CDI \",\"content\":\"Bonjour {candidat}\"}"));
        call(get(path), colleagueId, "RECRUITER", null).andExpect(jsonPath("$[0].name").value("CDI"));
        call(put(path + "/" + id), strangerId, "RECRUITER", "{\"name\":\"X\",\"content\":\"Y\"}").andExpect(status().isNotFound());
        call(put(path + "/" + id), colleagueId, "RECRUITER", "{\"name\":\"CDI cadre\",\"content\":\"Bonjour\"}")
                .andExpect(jsonPath("$.name").value("CDI cadre"));
        call(delete(path + "/" + id), colleagueId, "RECRUITER", null).andExpect(status().isNoContent());
        for (int i = 0; i < 30; i++) {
            templates.save(OfferTemplate.builder().id(UUID.randomUUID()).companyId(companyId).name("M" + i).content("x").build());
        }
        call(post(path), memberId, "RECRUITER", "{\"name\":\"De trop\",\"content\":\"x\"}").andExpect(status().isConflict());
        UUID alone = UUID.randomUUID();
        FakeServices.on("GET /internal/v1/companies/by-member/" + alone, 404, "{}");
        call(get(path), alone, "RECRUITER", null).andExpect(status().isForbidden());
        call(get(BASE + "/onboardings"), alone, "RECRUITER", null).andExpect(jsonPath("$.length()").value(0));
    }

    @Test
    void theChecklistOfTheCompanyStartsWithTheSignature() throws Exception {
        String path = BASE + "/onboarding-template";
        call(get(path), memberId, "RECRUITER", null).andExpect(jsonPath("$.length()").value(6));
        String task = "{\"items\":[{\"kind\":\"TASK\",\"title\":\"Préparer le badge\",\"assigneeId\":\"%s\",\"forCandidate\":false,\"dueDays\":-2},"
                + "{\"kind\":\"DOCUMENT\",\"title\":\"Pièce d'identité\",\"forCandidate\":false,\"dueDays\":-7},"
                + "{\"kind\":\"TASK\",\"title\":\"Lire le livret\",\"forCandidate\":true,\"dueDays\":0}]}";
        call(put(path), memberId, "RECRUITER", task.formatted(colleagueId)).andExpect(status().isForbidden());
        call(put(path), ownerId, "RECRUITER", task.formatted(strangerId)).andExpect(status().isBadRequest());
        call(put(path), ownerId, "RECRUITER", task.formatted(colleagueId)).andExpect(jsonPath("$[1].forCandidate").value(true));

        signed();
        call(get(BASE + "/onboardings?applicationId=" + applicationId), colleagueId, "RECRUITER", null)
                .andExpect(jsonPath("$[0].items.length()").value(3)).andExpect(jsonPath("$[0].canReadDocuments").value(false))
                .andExpect(jsonPath("$[0].items[1].assigneeId").value(colleagueId.toString()))
                .andExpect(jsonPath("$[0].items[1].dueOn").value(start.minusDays(2).toString()));
        await().untilAsserted(() -> assertThat(notifications.findAll()).filteredOn(n -> n.getUserId().equals(colleagueId))
                .extracting("message").containsExactly("Une tâche d'accueil vous est confiée"));
        call(get(BASE + "/onboardings/me"), candidateId, "CANDIDATE", null).andExpect(jsonPath("$[0].items.length()").value(2))
                .andExpect(content().string(not(containsString("badge"))));

        String badge = item("Préparer le badge");
        String booklet = item("Lire le livret");
        call(patch(BASE + "/onboarding-items/" + badge), candidateId, "CANDIDATE", "{\"done\":true}").andExpect(status().isNotFound());
        call(patch(BASE + "/onboarding-items/" + badge), strangerId, "RECRUITER", "{\"done\":true}").andExpect(status().isForbidden());
        call(patch(BASE + "/onboarding-items/" + booklet), memberId, "RECRUITER", "{\"done\":true}").andExpect(status().isConflict());
        call(patch(BASE + "/onboarding-items/" + item("Pièce d'identité")), candidateId, "CANDIDATE", "{\"done\":true}")
                .andExpect(status().isConflict());
        call(patch(BASE + "/onboarding-items/" + badge), memberId, "RECRUITER", "{\"done\":true}").andExpect(jsonPath("$.status").value("DONE"));
        call(patch(BASE + "/onboarding-items/" + badge), memberId, "RECRUITER", "{\"done\":false}")
                .andExpect(jsonPath("$.completedAt").value(nullValue()));
        call(patch(BASE + "/onboarding-items/" + booklet), candidateId, "CANDIDATE", "{\"done\":true}").andExpect(status().isOk());
    }

    @Test
    void aDocumentIsSentCheckedAndSentAgain() throws Exception {
        signed();
        String card = item("Pièce d'identité");
        String file = BASE + "/onboarding-items/" + card + "/file";
        upload(UUID.randomUUID(), card, "cin.pdf", PDF).andExpect(status().isNotFound());
        upload(candidateId, card, "cin.pdf", "MZ un programme".getBytes(StandardCharsets.UTF_8)).andExpect(status().is4xxClientError());
        upload(candidateId, card, "cin.pdf", new byte[0]).andExpect(status().isBadRequest());
        upload(candidateId, card, "cin.pdf", new byte[5 * 1024 * 1024 + 1]).andExpect(status().is(413));
        upload(candidateId, item("Créer les comptes et les accès"), "cin.pdf", PDF).andExpect(status().isNotFound());
        call(get(file), ownerId, "RECRUITER", null).andExpect(status().isNotFound());
        upload(candidateId, card, "C:\\docs\\cin.exe", PDF).andExpect(jsonPath("$.status").value("SUBMITTED"))
                .andExpect(jsonPath("$.fileName").value("cin.pdf"));
        assertThat(documents.findById(UUID.fromString(card)).orElseThrow().getContent()).isNotEqualTo(PDF);

        call(get(file), colleagueId, "RECRUITER", null).andExpect(status().isForbidden());
        call(get(file), ownerId, "RECRUITER", null).andExpect(status().isOk()).andExpect(content().bytes(PDF))
                .andExpect(header().string("Content-Disposition", containsString("attachment")));
        call(get(file), candidateId, "CANDIDATE", null).andExpect(content().bytes(PDF));
        await().untilAsserted(() -> assertThat(FakeServices.calls(AUDIT)).extracting(FakeServices.Call::body)
                .filteredOn(body -> body.contains("HIRING_DOCUMENT_VIEWED")).hasSize(1));

        String review = BASE + "/onboarding-items/" + card + "/review";
        call(post(review), colleagueId, "RECRUITER", "{\"accepted\":true}").andExpect(status().isForbidden());
        call(post(review), ownerId, "RECRUITER", "{\"accepted\":false}").andExpect(status().isBadRequest());
        call(post(review), ownerId, "RECRUITER", "{\"accepted\":false,\"comment\":\"Illisible\"}")
                .andExpect(jsonPath("$.status").value("TODO")).andExpect(jsonPath("$.fileName").value(nullValue()));
        assertThat(documents.existsById(UUID.fromString(card))).isFalse();
        call(post(review), ownerId, "RECRUITER", "{\"accepted\":true}").andExpect(status().isConflict());
        upload(candidateId, card, null, PDF).andExpect(jsonPath("$.fileName").value("Pièce d'identité.pdf"))
                .andExpect(jsonPath("$.comment").value(nullValue()));
        call(post(review), ownerId, "RECRUITER", "{\"accepted\":true}").andExpect(jsonPath("$.status").value("DONE"));
        upload(candidateId, card, "cin.pdf", PDF).andExpect(status().isConflict());

        call(delete(BASE + "/onboarding-items/" + card), colleagueId, "RECRUITER", null).andExpect(status().isForbidden());
        call(delete(BASE + "/onboarding-items/" + card), ownerId, "RECRUITER", null).andExpect(status().isNoContent());
        assertThat(documents.existsById(UUID.fromString(card))).isFalse();
    }

    @Test
    void theTeamAddsToTheChecklist() throws Exception {
        String path = BASE + "/onboardings/" + signed() + "/items";
        String item = "{\"kind\":\"%s\",\"title\":\"%s\",\"assigneeId\":%s,\"forCandidate\":false,\"dueOn\":\"" + start + "\"}";
        call(post(path), memberId, "RECRUITER", item.formatted("TASK", "Déjeuner", "null"))
                .andExpect(status().isCreated()).andExpect(jsonPath("$.assigneeId").value(memberId.toString()));
        call(post(path), memberId, "RECRUITER", item.formatted("TASK", "Visite", "\"" + colleagueId + "\"")).andExpect(status().isCreated());
        call(post(path), memberId, "RECRUITER", item.formatted("TASK", "Visite", "\"" + strangerId + "\"")).andExpect(status().isBadRequest());
        call(post(path), memberId, "RECRUITER", item.formatted("DOCUMENT", "Permis", "null")).andExpect(jsonPath("$.forCandidate").value(true));
        call(post(path), strangerId, "RECRUITER", item.formatted("TASK", "Visite", "null")).andExpect(status().isForbidden());
        call(post(BASE + "/onboardings/" + UUID.randomUUID() + "/items"), memberId, "RECRUITER", item.formatted("TASK", "Visite", "null"))
                .andExpect(status().isNotFound());
        assertThat(notifications.findAll()).filteredOn(n -> n.getUserId().equals(candidateId)).extracting("message")
                .anyMatch(message -> message.toString().contains("Permis"));
        for (int i = items.findAll().size(); i < 60; i++) {
            call(post(path), memberId, "RECRUITER", item.formatted("TASK", "T" + i, "null")).andExpect(status().isCreated());
        }
        call(post(path), memberId, "RECRUITER", item.formatted("TASK", "De trop", "null")).andExpect(status().isConflict());
    }

    @Test
    void everythingFollowsTheCandidatesPersonalData() throws Exception {
        signed();
        upload(candidateId, item("Pièce d'identité"), "cin.pdf", PDF).andExpect(status().isOk());
        call(get("/internal/v1/candidates/" + candidateId + "/export"), UUID.randomUUID(), "SERVICE", null)
                .andExpect(jsonPath("$.offerLetters[0].status").value("SIGNED"))
                .andExpect(jsonPath("$.onboardings[0].items.length()").value(3))
                .andExpect(jsonPath("$.onboardings[0].items[*].fileName", hasItem("cin.pdf")));
        call(delete("/internal/v1/candidates/" + candidateId + "/data"), UUID.randomUUID(), "SERVICE", null)
                .andExpect(status().is2xxSuccessful());
        assertThat(letters.count() + onboardings.count() + items.count() + documents.count()).isZero();
    }
}
