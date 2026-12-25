package com.smartrecruit.user.controller;

import com.jayway.jsonpath.JsonPath;
import com.smartrecruit.user.repository.CompanyRepository;
import com.smartrecruit.user.security.InternalIdentityVerifier;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;

import java.util.UUID;

import static com.smartrecruit.user.support.GatewayIdentity.as;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.matchesPattern;
import static org.hamcrest.Matchers.not;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** BE-COMP-17 — address and public pages of the career site. */
@SpringBootTest
@AutoConfigureMockMvc
class CareerSiteIntegrationTest {

    private final UUID recruiterId = UUID.randomUUID();

    @Autowired
    private MockMvc mockMvc;
    @Autowired
    private CompanyRepository companies;
    @Autowired
    private InternalIdentityVerifier verifier;

    @BeforeEach
    void clean() {
        companies.deleteAll();
    }

    private ResultActions create(UUID recruiter, String name) throws Exception {
        return mockMvc.perform(post("/api/v1/users/companies").with(as(verifier, recruiter, "RECRUITER"))
                        .contentType(MediaType.APPLICATION_JSON).content("{\"name\": \"%s\", \"sector\": \"IT\"}".formatted(name)))
                .andExpect(status().isCreated());
    }

    private ResultActions change(String id, String json) throws Exception {
        return mockMvc.perform(patch("/api/v1/users/companies/" + id).with(as(verifier, recruiterId, "RECRUITER"))
                .contentType(MediaType.APPLICATION_JSON).content(json));
    }

    private static String id(ResultActions created) throws Exception {
        return JsonPath.read(created.andReturn().getResponse().getContentAsString(), "$.id");
    }

    @Test
    void theAddressComesFromTheNameAndStaysUnique() throws Exception {
        create(recruiterId, "Société Générale & Cie").andExpect(jsonPath("$.slug").value("societe-generale-cie"));
        create(UUID.randomUUID(), "Societe generale cie")
                .andExpect(jsonPath("$.slug").value(matchesPattern("societe-generale-cie-[0-9a-f]{8}")));
        create(UUID.randomUUID(), "شركة").andExpect(jsonPath("$.slug").value(matchesPattern("[0-9a-f]{8}")));
        create(UUID.randomUUID(), "Une entreprise au nom vraiment beaucoup trop long")
                .andExpect(jsonPath("$.slug").value("une-entreprise-au-nom-vraiment"));
    }

    @Test
    void membersChangeTheAddress() throws Exception {
        create(UUID.randomUUID(), "Globex");
        String id = id(create(recruiterId, "Acme"));
        change(id, "{\"slug\": \"acme-tunisie\"}").andExpect(status().isOk()).andExpect(jsonPath("$.slug").value("acme-tunisie"));
        change(id, "{\"slug\": \"acme-tunisie\"}").andExpect(status().isOk());
        change(id, "{\"slug\": \"globex\"}").andExpect(status().isConflict());
        for (String wrong : new String[]{"\"A b\"", "\"-acme\"", "\"ab\"", "null"}) {
            change(id, "{\"slug\": " + wrong + "}").andExpect(status().isBadRequest()).andExpect(jsonPath("$.fieldErrors.slug").isNotEmpty());
        }
        mockMvc.perform(get("/api/v1/users/companies/by-slug/acme")).andExpect(status().isNotFound());
    }

    @Test
    void visitorsReadTheSiteWithoutItsMembers() throws Exception {
        String id = id(create(recruiterId, "Acme"));
        change(id, "{\"tagline\": \"On \\\"livre\\\" vite\", \"logoUrl\": \"https://acme.tn/logo.png\"}").andExpect(status().isOk());

        mockMvc.perform(get("/api/v1/users/companies/by-slug/acme")).andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value(id)).andExpect(jsonPath("$.members").doesNotExist());
        mockMvc.perform(get("/api/v1/users/companies/by-slug/acme/head")).andExpect(status().isOk())
                .andExpect(content().contentType("text/html;charset=UTF-8"))
                .andExpect(content().string(containsString("recrutement · Acme</title>")))
                .andExpect(content().string(containsString("On &quot;livre&quot; vite")))
                .andExpect(content().string(containsString("href=\"http://frontend.test/careers/acme\"")))
                .andExpect(content().string(containsString("og:image\" content=\"https://acme.tn/logo.png\"")))
                .andExpect(content().string(not(containsString("noindex"))));
        mockMvc.perform(get("/api/v1/users/companies/by-slug/unknown/head")).andExpect(status().isOk())
                .andExpect(content().string(containsString("noindex")));
    }
}
