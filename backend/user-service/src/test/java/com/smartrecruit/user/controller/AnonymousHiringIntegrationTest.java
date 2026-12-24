package com.smartrecruit.user.controller;

import com.smartrecruit.user.model.Company;
import com.smartrecruit.user.repository.CandidateProfileRepository;
import com.smartrecruit.user.repository.CompanyRepository;
import com.smartrecruit.user.security.InternalIdentityVerifier;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;

import java.io.IOException;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

import static com.smartrecruit.user.support.GatewayIdentity.as;
import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.empty;
import static org.hamcrest.Matchers.not;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** BE-APP-09: with the guard on, as in production, for a candidate also listed in the talent search (BE-USER-06). */
@SpringBootTest(properties = "anonymous-hiring.enabled=true")
@AutoConfigureMockMvc
class AnonymousHiringIntegrationTest {

    private static final String ME = "/api/v1/users/candidates/me";
    private static final HttpServer APPLICATIONS;
    private static volatile int answerStatus;
    private static volatile String answer;
    private static volatile String query;

    static {
        try {
            APPLICATIONS = HttpServer.create(new InetSocketAddress("localhost", 0), 0);
        } catch (IOException e) {
            throw new IllegalStateException(e);
        }
        APPLICATIONS.createContext("/internal/v1/applications/", exchange -> {
            boolean service = "SERVICE".equals(exchange.getRequestHeaders().getFirst(InternalIdentityVerifier.USER_ROLE));
            query = exchange.getRequestURI().getQuery();
            byte[] body = answer.getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().add("Content-Type", "application/json");
            exchange.sendResponseHeaders(service ? answerStatus : 403, body.length == 0 ? -1 : body.length);
            exchange.getResponseBody().write(body);
            exchange.close();
        });
        APPLICATIONS.start();
    }

    @DynamicPropertySource
    static void pointToFake(DynamicPropertyRegistry registry) {
        registry.add("gdpr.erasure.application-service-uri", () -> "http://localhost:" + APPLICATIONS.getAddress().getPort());
    }

    @AfterAll
    static void stop() {
        APPLICATIONS.stop(0);
    }

    @Autowired
    private MockMvc mockMvc;
    @Autowired
    private InternalIdentityVerifier verifier;
    @Autowired
    private CandidateProfileRepository profiles;
    @Autowired
    private CompanyRepository companies;

    private final UUID candidate = UUID.randomUUID();
    private final UUID recruiter = UUID.randomUUID();
    private final UUID company = UUID.randomUUID();

    @BeforeEach
    void setUp() throws Exception {
        profiles.deleteAll();
        companies.deleteAll();
        companies.save(Company.builder().id(company).name("Acme").sector("IT").members(new ArrayList<>(List.of(recruiter))).build());
        asCandidate(ME, """
                {"firstName": "Alice", "lastName": "Martin", "email": "alice@example.com", "phone": "+216 20 123 456",
                 "location": "Tunis", "headline": "Alice, dev", "about": "Je suis Alice", "skills": ["Java"],
                 "experiences": [{"title": "Dev", "company": "Globex", "startDate": "2022-01", "description": "Alice chez Globex"}],
                 "education": [{"degree": "Master", "institution": "ESPRIT", "year": 2005}], "languages": ["Anglais"],
                 "certifications": [{"name": "CKA", "issuer": "CNCF", "issuedAt": "2024-01-01", "credentialUrl": "https://cncf.test/alice"}],
                 "softSkills": ["Écoute"], "interests": ["Échecs"]}""", 201);
        asCandidate(ME + "/visibility",
                "{\"phone\": true, \"location\": true, \"expectedSalary\": true, \"searchable\": true}", 200);
        mockMvc.perform(multipart(ME + "/cv").file(new MockMultipartFile("file", "cv.pdf", "application/pdf",
                CandidateCvIntegrationTest.PDF)).with(as(verifier, candidate, "CANDIDATE"))).andExpect(status().isOk());
        answerStatus = 200;
        answer = "{\"hidden\": true}";
        query = null;
    }

    private void asCandidate(String url, String json, int expected) throws Exception {
        mockMvc.perform(put(url).with(as(verifier, candidate, "CANDIDATE")).contentType(MediaType.APPLICATION_JSON).content(json))
                .andExpect(status().is(expected));
    }

    private ResultActions open(String suffix, UUID viewer, String role) throws Exception {
        return mockMvc.perform(get("/api/v1/users/candidates/" + candidate + suffix).with(as(verifier, viewer, role)));
    }

    private void expectHidden() throws Exception {
        open("", recruiter, "RECRUITER").andExpect(status().isOk()).andExpect(jsonPath("$.anonymous").value(true))
                .andExpect(jsonPath("$.firstName").isEmpty()).andExpect(jsonPath("$.email").isEmpty());
        open("/cv", recruiter, "RECRUITER").andExpect(status().isForbidden());
        open("/photo", recruiter, "RECRUITER").andExpect(status().isForbidden());
    }

    private void expectVisible(UUID viewer, String role) throws Exception {
        open("", viewer, role).andExpect(status().isOk()).andExpect(jsonPath("$.anonymous").value(false))
                .andExpect(jsonPath("$.firstName").value("Alice"));
        open("/cv", viewer, role).andExpect(status().isOk());
        open("/photo", viewer, role).andExpect(status().isNotFound()); // allowed, but Alice has no photo
    }

    @Test
    void aSearchableCandidateStaysHiddenOnProfileCvAndPhoto() throws Exception {
        expectHidden();
        assertThat(query).contains("candidateId=" + candidate, "companyId=" + company);

        open("", recruiter, "RECRUITER")
                .andExpect(content().string(not(containsString("Alice")))).andExpect(content().string(not(containsString("alice"))))
                .andExpect(content().string(not(containsString("ESPRIT")))).andExpect(content().string(not(containsString("+216"))))
                .andExpect(jsonPath("$.location").isEmpty()).andExpect(jsonPath("$.cvUrl").isEmpty())
                .andExpect(jsonPath("$.education", empty())).andExpect(jsonPath("$.certifications", empty()))
                .andExpect(jsonPath("$.softSkills", empty())).andExpect(jsonPath("$.interests", empty()))
                // What the recruiter needs to assess the application remains.
                .andExpect(jsonPath("$.skills[0].name").value("Java")).andExpect(jsonPath("$.languages[0].language").value("Anglais"))
                .andExpect(jsonPath("$.experiences[0].company").value("Globex"));
    }

    private ResultActions search(UUID viewer, String role) throws Exception {
        return mockMvc.perform(get("/api/v1/users/candidates/search").with(as(verifier, viewer, role)));
    }

    @Test
    void theTalentSearchLeavesOutWhoeverIsHiddenFromTheCompany() throws Exception {
        answer = "[\"%s\"]".formatted(candidate);
        search(recruiter, "RECRUITER").andExpect(status().isOk()).andExpect(jsonPath("$.content", empty()))
                .andExpect(jsonPath("$.totalElements").value(0));
        assertThat(query).isEqualTo("companyId=" + company);

        answer = "[\"%s\"]".formatted(UUID.randomUUID());
        search(recruiter, "RECRUITER").andExpect(jsonPath("$.content[0].firstName").value("Alice"));
        answer = "[]";
        search(recruiter, "RECRUITER").andExpect(jsonPath("$.content[0].firstName").value("Alice"));
    }

    @Test
    void anAnonymousCandidateIsNeitherRecommendedNorAddedToATalentList() throws Exception {
        answer = "[\"%s\"]".formatted(candidate);
        String internal = "/internal/v1/candidates/searchable";
        mockMvc.perform(get(internal).param("companyId", company.toString()).with(as(verifier, new UUID(0, 0), "SERVICE")))
                .andExpect(jsonPath("$", empty()));
        mockMvc.perform(get(internal + "/profiles").param("companyId", company.toString()).param("ids", candidate.toString())
                .with(as(verifier, new UUID(0, 0), "SERVICE"))).andExpect(jsonPath("$", empty()));
        String list = mockMvc.perform(post("/api/v1/users/talent-lists").with(as(verifier, recruiter, "RECRUITER"))
                        .contentType(MediaType.APPLICATION_JSON).content("{\"name\": \"Java\"}"))
                .andReturn().getResponse().getContentAsString();
        mockMvc.perform(put("/api/v1/users/talent-lists/" + com.jayway.jsonpath.JsonPath.read(list, "$.id") + "/candidates/" + candidate)
                        .with(as(verifier, recruiter, "RECRUITER")).contentType(MediaType.APPLICATION_JSON).content("{\"tags\": []}"))
                .andExpect(status().isNotFound());
    }

    @Test
    void theTalentSearchShowsNobodyWhenApplicationServiceDoesNotAnswer() throws Exception {
        for (String unusable : List.of("", "not json")) {
            answer = unusable;
            search(recruiter, "RECRUITER").andExpect(status().isServiceUnavailable()).andExpect(content().string(not(containsString("Alice"))));
        }
        answerStatus = 500;
        search(recruiter, "RECRUITER").andExpect(status().isServiceUnavailable());

        search(UUID.randomUUID(), "RECRUITER").andExpect(jsonPath("$.content[0].firstName").value("Alice"));
        search(UUID.randomUUID(), "ADMIN").andExpect(jsonPath("$.content[0].firstName").value("Alice"));
    }

    @Test
    void theIdentityAppearsOnceApplicationServiceAllowsIt() throws Exception {
        answer = "{\"hidden\": false}";
        expectVisible(recruiter, "RECRUITER");
    }

    @Test
    void theIdentityStaysHiddenWhenApplicationServiceDoesNotAnswer() throws Exception {
        answerStatus = 500;
        expectHidden();
        answerStatus = 200;
        answer = "";
        expectHidden();
        answer = "not json";
        expectHidden();
    }

    @Test
    void adminsRecruitersWithoutCompanyAndTheCandidateAreNotConcerned() throws Exception {
        expectVisible(UUID.randomUUID(), "ADMIN");
        expectVisible(UUID.randomUUID(), "RECRUITER");
        open("/cv", candidate, "CANDIDATE").andExpect(status().isOk());
        assertThat(query).as("application-service is not asked").isNull();
    }
}
