package com.smartrecruit.dashboard.controller;

import com.jayway.jsonpath.JsonPath;
import com.smartrecruit.dashboard.repository.AuditLogRepository;
import com.smartrecruit.dashboard.repository.FaqArticleRepository;
import com.smartrecruit.dashboard.repository.SupportRequestRepository;
import com.smartrecruit.dashboard.support.AbstractUpstreamIntegrationTest;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

import java.util.List;
import java.util.UUID;

import static com.smartrecruit.dashboard.support.SignedRequests.asService;
import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.contains;
import static org.hamcrest.Matchers.hasSize;
import static org.hamcrest.Matchers.nullValue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** BE-SUP-01: FAQ, support requests, and their export and erasure by user-service. */
class SupportIntegrationTest extends AbstractUpstreamIntegrationTest {

    private static final String FAQ = "/api/v1/support/faq";
    private static final String REQUESTS = "/api/v1/support/requests";
    private static final String NOTIFICATIONS = "/internal/v1/notifications";
    private static final String INTERNAL = "/internal/v1/candidates/{id}";

    @Autowired
    private FaqArticleRepository articles;

    @Autowired
    private SupportRequestRepository requests;

    @Autowired
    private AuditLogRepository auditLog;

    private final UUID candidate = UUID.randomUUID();

    @BeforeEach
    void setUp() {
        articles.deleteAll();
        requests.deleteAll();
        auditLog.deleteAll();
    }

    private static MockHttpServletRequestBuilder json(MockHttpServletRequestBuilder request, String body) {
        return request.contentType(MediaType.APPLICATION_JSON).content(body);
    }

    private static String article(String question, String answer) {
        return "{\"question\": \"%s\", \"answer\": \"%s\"}".formatted(question, answer);
    }

    private static String id(ResultActions result) throws Exception {
        return JsonPath.read(result.andReturn().getResponse().getContentAsString(), "$.id");
    }

    private String createArticle(String question, String answer) throws Exception {
        return id(asAdmin(json(post(FAQ), article(question, answer))).andExpect(status().isCreated()));
    }

    private ResultActions send(UUID author, String role, String subject) throws Exception {
        return perform(json(post(REQUESTS), "{\"subject\": \"%s\", \"message\": \"Bonjour\"}".formatted(subject)), author, role);
    }

    private ResultActions handle(String requestId, String body) throws Exception {
        return asAdmin(json(patch(REQUESTS + "/{id}", requestId), body));
    }

    @Test
    void faqSearchNeedsEveryWordWhateverCaseAndAccents() throws Exception {
        createArticle("Supprimer mon compte", "Depuis les paramètres de sécurité.");
        createArticle("Déposer un CV", "Au format PDF, depuis le profil.");

        perform(get(FAQ), candidate, "CANDIDATE").andExpect(status().isOk())
                .andExpect(jsonPath("$[*].question", contains("Déposer un CV", "Supprimer mon compte")));
        perform(get(FAQ).param("q", "  PARAMETRES   compte "), candidate, "CANDIDATE")
                .andExpect(jsonPath("$[*].question", contains("Supprimer mon compte")));
        perform(get(FAQ).param("q", "compte pdf"), candidate, "RECRUITER").andExpect(jsonPath("$", hasSize(0)));
        perform(get(FAQ).param("q", " "), candidate, "CANDIDATE").andExpect(jsonPath("$", hasSize(2)));
    }

    @Test
    void adminsEditAndDeleteArticles() throws Exception {
        String id = createArticle(" Question ", " Réponse ");

        asAdmin(json(put(FAQ + "/{id}", id), article("Nouvelle question", "Nouvelle réponse")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value(id))
                .andExpect(jsonPath("$.question").value("Nouvelle question"));
        assertThat(articles.count()).isEqualTo(1);

        asAdmin(json(put(FAQ + "/{id}", UUID.randomUUID()), article("a", "b"))).andExpect(status().isNotFound())
                .andExpect(jsonPath("$.message").value("Article introuvable"));
        asAdmin(delete(FAQ + "/{id}", id)).andExpect(status().isNoContent());
        asAdmin(delete(FAQ + "/{id}", id)).andExpect(status().isNoContent());
        assertThat(articles.count()).isZero();
    }

    @Test
    void invalidArticlesAreRefused() throws Exception {
        asAdmin(json(post(FAQ), article(" ", "b"))).andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.fieldErrors.question").value("La question est obligatoire"));
        asAdmin(json(post(FAQ), article("q".repeat(201), "b"))).andExpect(status().isBadRequest());
        asAdmin(json(post(FAQ), article("a", "r".repeat(5001)))).andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.fieldErrors.answer").exists());
        assertThat(articles.count()).isZero();
        createArticle("q".repeat(200), "r".repeat(5000));
    }

    @Test
    void onlyAdminsManageTheFaqAndTheRequests() throws Exception {
        String id = UUID.randomUUID().toString();
        for (String role : List.of("CANDIDATE", "RECRUITER")) {
            for (MockHttpServletRequestBuilder request : List.of(json(post(FAQ), article("a", "b")),
                    json(put(FAQ + "/{id}", id), article("a", "b")), delete(FAQ + "/{id}", id), get(REQUESTS),
                    json(patch(REQUESTS + "/{id}", id), "{\"status\": \"RESOLVED\"}"))) {
                perform(request, candidate, role).andExpect(status().isForbidden());
            }
        }
        send(UUID.randomUUID(), "ADMIN", "x").andExpect(status().isForbidden());
        asAdmin(get(REQUESTS + "/me")).andExpect(status().isForbidden());
        mockMvc.perform(get(FAQ)).andExpect(status().isUnauthorized());
        assertThat(articles.count()).isZero();
    }

    @Test
    void anAuthorSeesOnlyTheirOwnRequests() throws Exception {
        send(candidate, "CANDIDATE", " Mon CV ").andExpect(status().isCreated())
                .andExpect(jsonPath("$.authorId").value(candidate.toString()))
                .andExpect(jsonPath("$.authorRole").value("CANDIDATE"))
                .andExpect(jsonPath("$.subject").value("Mon CV"))
                .andExpect(jsonPath("$.status").value("OPEN"))
                .andExpect(jsonPath("$.reply").value(nullValue()));
        send(UUID.randomUUID(), "RECRUITER", "Mon offre").andExpect(status().isCreated());

        perform(get(REQUESTS + "/me"), candidate, "CANDIDATE").andExpect(status().isOk())
                .andExpect(jsonPath("$[*].subject", contains("Mon CV")));
        send(candidate, "CANDIDATE", " ").andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.fieldErrors.subject").value("Le sujet est obligatoire"));
    }

    @Test
    void anAccountHasAtMostTenPendingRequests() throws Exception {
        String first = id(send(candidate, "CANDIDATE", "n0"));
        for (int i = 1; i < 10; i++) {
            send(candidate, "CANDIDATE", "n" + i).andExpect(status().isCreated());
        }
        handle(first, "{\"status\": \"IN_PROGRESS\"}").andExpect(status().isOk());
        send(candidate, "CANDIDATE", "trop").andExpect(status().isConflict())
                .andExpect(jsonPath("$.message").value("Vous avez déjà 10 demandes en cours : attendez notre réponse"));
        send(UUID.randomUUID(), "CANDIDATE", "autre compte").andExpect(status().isCreated());

        handle(first, "{\"status\": \"RESOLVED\"}").andExpect(status().isOk());
        send(candidate, "CANDIDATE", "place libre").andExpect(status().isCreated());
    }

    @Test
    void adminsListRequestsByStatusNewestFirst() throws Exception {
        String old = id(send(candidate, "CANDIDATE", "ancienne"));
        send(candidate, "CANDIDATE", "récente");
        handle(old, "{\"status\": \"RESOLVED\"}");

        asAdmin(get(REQUESTS)).andExpect(status().isOk())
                .andExpect(jsonPath("$.content[*].subject", contains("récente", "ancienne")));
        asAdmin(get(REQUESTS).param("status", "RESOLVED"))
                .andExpect(jsonPath("$.content[*].subject", contains("ancienne")));
        // out of range paging is brought back in range instead of failing
        asAdmin(get(REQUESTS).param("page", "-1").param("size", "0")).andExpect(status().isOk())
                .andExpect(jsonPath("$.content", hasSize(1)));
        asAdmin(get(REQUESTS).param("status", "UNKNOWN")).andExpect(status().isBadRequest());
    }

    @Test
    void aReplyIsStoredAuditedAndNotifiedToTheAuthor() throws Exception {
        String id = id(send(candidate, "CANDIDATE", "Mon CV"));
        UUID admin = UUID.randomUUID();
        FAKE.respond("POST", NOTIFICATIONS, 201, "");

        perform(json(patch(REQUESTS + "/{id}", id), "{\"status\": \"RESOLVED\", \"reply\": \" Corrigé \"}"), admin, "ADMIN")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("RESOLVED"))
                .andExpect(jsonPath("$.reply").value("Corrigé"))
                .andExpect(jsonPath("$.repliedAt").isNotEmpty());

        var call = FAKE.callsTo("POST", NOTIFICATIONS).getFirst();
        assertThat(call.role()).isEqualTo("SERVICE");
        assertThat(call.body()).contains(candidate.toString(), "SUPPORT_REPLY", "« Mon CV »", "/help");
        assertThat(auditLog.findAll()).singleElement().satisfies(entry -> {
            assertThat(entry.getAction()).isEqualTo("SUPPORT_REQUEST_HANDLED");
            assertThat(entry.getActorId()).isEqualTo(admin);
            assertThat(entry.getResourceId()).hasToString(id);
        });
    }

    @Test
    void aBlankReplyKeepsThePreviousOneAndNotifiesNobody() throws Exception {
        String id = id(send(candidate, "CANDIDATE", "Mon CV"));
        // notifications answer 404 here: the reply is saved all the same
        handle(id, "{\"status\": \"IN_PROGRESS\", \"reply\": \"On regarde\"}").andExpect(status().isOk());
        assertThat(FAKE.callsTo("POST", NOTIFICATIONS)).hasSize(1);

        handle(id, "{\"status\": \"RESOLVED\", \"reply\": \"  \"}").andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("RESOLVED"))
                .andExpect(jsonPath("$.reply").value("On regarde"));
        assertThat(FAKE.callsTo("POST", NOTIFICATIONS)).hasSize(1);
    }

    @Test
    void handlingNeedsAnExistingRequestAndAValidStatus() throws Exception {
        handle(UUID.randomUUID().toString(), "{\"status\": \"RESOLVED\"}").andExpect(status().isNotFound())
                .andExpect(jsonPath("$.message").value("Demande introuvable"));
        String id = id(send(candidate, "CANDIDATE", "Mon CV"));
        handle(id, "{\"reply\": \"ok\"}").andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.fieldErrors.status").value("Le statut est obligatoire"));
        handle(id, "{\"status\": \"CLOSED\"}").andExpect(status().isBadRequest());
        assertThat(auditLog.count()).isZero();
    }

    @Test
    void userServiceExportsAndErasesTheRequestsOfOneAccount() throws Exception {
        UUID other = UUID.randomUUID();
        send(candidate, "CANDIDATE", "à effacer");
        send(other, "CANDIDATE", "à garder");

        mockMvc.perform(asService(get(INTERNAL + "/export", candidate), verifier)).andExpect(status().isOk())
                .andExpect(jsonPath("$.supportRequests[*].subject", contains("à effacer")));
        mockMvc.perform(asService(delete(INTERNAL + "/data", candidate), verifier)).andExpect(status().isNoContent());
        // erasure is retried by user-service: a second call is not an error
        mockMvc.perform(asService(delete(INTERNAL + "/data", candidate), verifier)).andExpect(status().isNoContent());

        assertThat(requests.findAll()).singleElement().satisfies(kept -> assertThat(kept.getAuthorId()).isEqualTo(other));
    }

    @Test
    void onlyServicesReachTheExportAndTheErasure() throws Exception {
        send(candidate, "CANDIDATE", "Mon CV");
        for (String role : List.of("CANDIDATE", "RECRUITER", "ADMIN")) {
            perform(delete(INTERNAL + "/data", candidate), candidate, role).andExpect(status().isForbidden());
            perform(get(INTERNAL + "/export", candidate), candidate, role).andExpect(status().isForbidden());
        }
        assertThat(requests.count()).isEqualTo(1);
    }
}
