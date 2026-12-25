package com.smartrecruit.user.controller;

import com.jayway.jsonpath.JsonPath;
import com.smartrecruit.user.model.Portfolio;
import com.smartrecruit.user.repository.CandidateProfileRepository;
import com.smartrecruit.user.repository.PortfolioRepository;
import com.smartrecruit.user.security.InternalIdentityVerifier;
import org.apache.pdfbox.Loader;
import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.text.PDFTextStripper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;

import java.util.List;
import java.util.UUID;

import static com.smartrecruit.user.controller.CandidateProfileCreateIntegrationTest.FULL_PROFILE;
import static com.smartrecruit.user.support.GatewayIdentity.as;
import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.contains;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.empty;
import static org.hamcrest.Matchers.not;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** BE-USER-07 (portfolio) and the download of BE-USER-08 (generated CV). */
@SpringBootTest
@AutoConfigureMockMvc
class PortfolioIntegrationTest {

    private static final String ME = "/api/v1/users/candidates/me";

    @Autowired
    private MockMvc mockMvc;
    @Autowired
    private InternalIdentityVerifier verifier;
    @Autowired
    private CandidateProfileRepository profiles;
    @Autowired
    private PortfolioRepository portfolios;

    private final UUID alice = UUID.randomUUID();

    @BeforeEach
    void setUp() throws Exception {
        portfolios.deleteAll();
        profiles.deleteAll();
        createProfile(alice, FULL_PROFILE);
    }

    private void createProfile(UUID id, String json) throws Exception {
        mockMvc.perform(put(ME).with(as(verifier, id, "CANDIDATE")).contentType(MediaType.APPLICATION_JSON).content(json))
                .andExpect(status().isCreated());
    }

    private ResultActions mine(UUID id) throws Exception {
        return mockMvc.perform(get(ME + "/portfolio").with(as(verifier, id, "CANDIDATE")));
    }

    private ResultActions save(UUID id, String json) throws Exception {
        return mockMvc.perform(put(ME + "/portfolio").with(as(verifier, id, "CANDIDATE"))
                .contentType(MediaType.APPLICATION_JSON).content(json));
    }

    private ResultActions visit(String slug) throws Exception {
        return mockMvc.perform(get("/api/v1/users/portfolios/" + slug));
    }

    @Test
    void theDraftSuggestsAnAddressThatCanBeSavedAsIs() throws Exception {
        String[][] names = {{"Élodie", "D'Arc Müller"}, {"محمد", "علي"}, {"Maximiliano-Alexandro", "Fernandez de la Vega"}};
        for (String[] name : names) {
            UUID id = UUID.randomUUID();
            createProfile(id, """
                    {"firstName": "%s", "lastName": "%s", "email": "a@example.com", "skills": [], "experiences": [],
                     "education": [], "languages": []}""".formatted(name[0], name[1]));
            String slug = JsonPath.read(mine(id).andExpect(status().isOk()).andExpect(jsonPath("$.published").value(false))
                    .andExpect(jsonPath("$.sections", contains("ABOUT", "SKILLS")))
                    .andReturn().getResponse().getContentAsString(), "$.slug");
            assertThat(slug).endsWith(id.toString().substring(0, 4));
            save(id, "{\"slug\": \"" + slug + "\", \"published\": false}").andExpect(status().isOk());
        }
        assertThat(portfolios.findAll()).extracting(Portfolio::getSlug)
                .anyMatch(slug -> slug.startsWith("elodie-d-arc-muller-"));
    }

    @Test
    void aSharedLinkHasATitleAndADescriptionWithoutJavaScript() throws Exception {
        UUID id = UUID.randomUUID();
        createProfile(id, """
                {"firstName": "Zoé", "lastName": "O'Neil & Co", "headline": "Dev \\"100%\\" Java", "email": "zoe@example.com",
                 "skills": [], "experiences": [], "education": [], "languages": []}""");
        save(id, "{\"slug\": \"zoe-oneil\", \"published\": true}").andExpect(status().isOk());

        String html = visit("zoe-oneil/preview").andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        assertThat(html).contains("<meta property=\"og:title\" content=\"Zoé O&#39;Neil &amp; Co\">",
                "<meta property=\"og:description\" content=\"Dev &quot;100%&quot; Java\">").doesNotContain("zoe@example.com");

        save(id, "{\"slug\": \"zoe-oneil\", \"published\": false}").andExpect(status().isOk());
        visit("zoe-oneil/preview").andExpect(status().isNotFound());
    }

    @Test
    void visitorsSeeOnlyTheSharedSectionsAndNeverTheContactDetails() throws Exception {
        save(alice, """
                {"slug": "alice", "published": true, "githubUrl": "https://github.com/alice", "linkedinUrl": "",
                 "sections": ["SKILLS", "SKILLS", "EDUCATION"],
                 "projects": [{"title": " API ", "description": " ", "url": "https://example.com", "technologies": ["Java", "java"]},
                              {"title": "Autre"}]}""")
                .andExpect(status().isOk()).andExpect(jsonPath("$.sections", contains("SKILLS", "EDUCATION")));

        visit("alice").andExpect(status().isOk()).andExpect(jsonPath("$.firstName").value("Alice"))
                .andExpect(jsonPath("$.skills", contains("Java", "Spring Boot")))
                .andExpect(jsonPath("$.education[0].institution").value("ESPRIT"))
                .andExpect(jsonPath("$.location").isEmpty()).andExpect(jsonPath("$.experiences").isEmpty())
                .andExpect(jsonPath("$.languages").isEmpty())
                .andExpect(jsonPath("$.githubUrl").value("https://github.com/alice")).andExpect(jsonPath("$.linkedinUrl").isEmpty())
                .andExpect(jsonPath("$.projects[0].title").value("API")).andExpect(jsonPath("$.projects[0].description").isEmpty())
                .andExpect(jsonPath("$.projects[0].technologies", contains("Java")))
                .andExpect(jsonPath("$.projects[1].technologies", empty()))
                .andExpect(content().string(not(containsString("+216"))))
                .andExpect(content().string(not(containsString("alice.martin@"))))
                .andExpect(content().string(not(containsString(alice.toString()))));

        save(alice, """
                {"slug": "alice", "published": true,
                 "sections": ["LOCATION", "ABOUT", "EXPERIENCES", "LANGUAGES", "CERTIFICATIONS"]}""").andExpect(status().isOk());
        visit("alice").andExpect(jsonPath("$.location").value("Tunis")).andExpect(jsonPath("$.experiences[0].company").value("Acme"))
                .andExpect(jsonPath("$.languages.length()").value(2)).andExpect(jsonPath("$.certifications", empty()))
                .andExpect(jsonPath("$.skills").isEmpty()).andExpect(jsonPath("$.projects", empty()));
    }

    @Test
    void anUnpublishedOrErasedPortfolioIsNotFound() throws Exception {
        String published = "{\"slug\": \"alice\", \"published\": true}";
        save(alice, published).andExpect(status().isOk());
        visit("alice").andExpect(status().isOk());
        save(alice, published.replace("true", "false")).andExpect(status().isOk());
        visit("alice").andExpect(status().isNotFound());
        visit("nobody").andExpect(status().isNotFound());

        save(alice, published).andExpect(status().isOk());
        mockMvc.perform(delete(ME).param("confirm", "true").with(as(verifier, alice, "CANDIDATE")))
                .andExpect(status().isNoContent());
        visit("alice").andExpect(status().isNotFound());
        assertThat(portfolios.count()).isZero();
    }

    @Test
    void anAddressBelongsToOneCandidate() throws Exception {
        UUID bob = UUID.randomUUID();
        createProfile(bob, FULL_PROFILE);
        save(alice, "{\"slug\": \"dev\", \"published\": true}").andExpect(status().isOk());
        save(bob, "{\"slug\": \"dev\", \"published\": true}").andExpect(status().isConflict());

        // Released once its owner takes another one.
        save(alice, "{\"slug\": \"alice\", \"published\": true}").andExpect(status().isOk());
        visit("dev").andExpect(status().isNotFound());
        save(bob, "{\"slug\": \"dev\", \"published\": true}").andExpect(status().isOk());
    }

    @Test
    void unsafeOrMalformedValuesAreRefused() throws Exception {
        for (String body : List.of(
                "{\"published\": true}",
                "{\"slug\": \"Alice\", \"published\": true}",
                "{\"slug\": \"al\", \"published\": true}",
                "{\"slug\": \"-alice\", \"published\": true}",
                "{\"slug\": \"alice/../x\", \"published\": true}",
                "{\"slug\": \"alice\", \"published\": true, \"websiteUrl\": \"javascript:alert(1)\"}",
                "{\"slug\": \"alice\", \"published\": true, \"githubUrl\": \"http://github.com/a\"}",
                "{\"slug\": \"alice\", \"published\": true, \"projects\": [null]}",
                "{\"slug\": \"alice\", \"published\": true, \"projects\": [{\"title\": \" \"}]}",
                "{\"slug\": \"alice\", \"published\": true, \"projects\": [{\"title\": \"x\", \"url\": \"data:text/html,x\"}]}",
                "{\"slug\": \"alice\", \"published\": true, \"sections\": [\"EMAIL\"]}")) {
            save(alice, body).andExpect(status().isBadRequest());
        }
        assertThat(portfolios.count()).isZero();
    }

    @Test
    void aProfileIsNeededAndOnlyCandidatesHaveAPortfolio() throws Exception {
        UUID nobody = UUID.randomUUID();
        mine(nobody).andExpect(status().isNotFound());
        save(nobody, "{\"slug\": \"nobody\", \"published\": true}").andExpect(status().isNotFound());
        mockMvc.perform(get(ME + "/portfolio").with(as(verifier, alice, "RECRUITER"))).andExpect(status().isForbidden());
        mockMvc.perform(get(ME + "/portfolio")).andExpect(status().isUnauthorized());
    }

    @Test
    void theCandidateDownloadsTheirGeneratedCv() throws Exception {
        byte[] pdf = mockMvc.perform(get(ME + "/resume.pdf").with(as(verifier, alice, "CANDIDATE")))
                .andExpect(status().isOk()).andExpect(content().contentType(MediaType.APPLICATION_PDF))
                .andExpect(header().string("Content-Disposition", containsString("attachment")))
                .andExpect(header().string("Cache-Control", "no-store")).andReturn().getResponse().getContentAsByteArray();
        assertThat(new String(pdf, 0, 5)).isEqualTo("%PDF-");

        mockMvc.perform(get(ME + "/resume.pdf").param("template", "baroque").with(as(verifier, alice, "CANDIDATE")))
                .andExpect(status().isBadRequest());
        mockMvc.perform(get(ME + "/resume.pdf").with(as(verifier, alice, "RECRUITER"))).andExpect(status().isForbidden());
    }

    @Test
    void theCvIsAdaptedToAnOfferWithoutInventingASkill() throws Exception {
        byte[] pdf = mockMvc.perform(post(ME + "/resume.pdf").with(as(verifier, alice, "CANDIDATE")).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"template\":\"moderne\",\"headline\":\"Profil Kafka\",\"about\":\"Pour vous\",\"skills\":[\"spring boot\",\"Cobol\"]}"))
                .andExpect(status().isOk()).andExpect(content().contentType(MediaType.APPLICATION_PDF)).andReturn().getResponse().getContentAsByteArray();
        try (PDDocument document = Loader.loadPDF(pdf)) {
            assertThat(new PDFTextStripper().getText(document)).contains("Profil Kafka", "Pour vous", "spring boot").doesNotContain("Cobol");
        }
        mockMvc.perform(post(ME + "/resume.pdf").with(as(verifier, alice, "CANDIDATE")).contentType(MediaType.APPLICATION_JSON)
                .content("{\"template\":\"moderne\"}")).andExpect(status().isBadRequest());
    }
}
