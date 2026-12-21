package com.smartrecruit.user.controller;

import com.jayway.jsonpath.JsonPath;
import com.smartrecruit.user.model.Company;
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

import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

import static com.smartrecruit.user.support.GatewayIdentity.as;
import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.contains;
import static org.hamcrest.Matchers.containsInAnyOrder;
import static org.hamcrest.Matchers.empty;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** BE-COMP-14 — benefits and banner of a company, and the internal lookup by benefit. */
@SpringBootTest
@AutoConfigureMockMvc
class CompanyBenefitsIntegrationTest {

    private static final UUID SERVICE_ID = new UUID(0, 0);

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private InternalIdentityVerifier verifier;

    @Autowired
    private CompanyRepository companyRepository;

    private final UUID recruiter = UUID.randomUUID();

    @BeforeEach
    void clean() {
        companyRepository.deleteAll();
    }

    private ResultActions create(String extraFields) throws Exception {
        return mockMvc.perform(post("/api/v1/users/companies").with(as(verifier, recruiter, "RECRUITER"))
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"name\": \"Acme\", \"sector\": \"IT\"" + extraFields + "}"));
    }

    private ResultActions patchCompany(String id, String json) throws Exception {
        return mockMvc.perform(patch("/api/v1/users/companies/" + id).with(as(verifier, recruiter, "RECRUITER"))
                .contentType(MediaType.APPLICATION_JSON).content(json));
    }

    private static String idOf(ResultActions created) throws Exception {
        return JsonPath.read(created.andExpect(status().isCreated()).andReturn().getResponse().getContentAsString(), "$.id");
    }

    @Test
    void benefitsAreTrimmedUniqueAndShownToEveryone() throws Exception {
        String id = idOf(create("""
                , "bannerUrl": "https://acme.test/banner.png",
                "benefits": [" Mutuelle ", "Télétravail", "MUTUELLE", "Tickets restaurant"]"""));

        mockMvc.perform(get("/api/v1/users/companies/" + id).with(as(verifier, UUID.randomUUID(), "CANDIDATE")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.bannerUrl").value("https://acme.test/banner.png"))
                .andExpect(jsonPath("$.benefits", contains("Mutuelle", "Télétravail", "Tickets restaurant")));
        mockMvc.perform(get("/api/v1/users/companies/me").with(as(verifier, recruiter, "RECRUITER")))
                .andExpect(jsonPath("$.bannerUrl").value("https://acme.test/banner.png"))
                .andExpect(jsonPath("$.benefits.length()").value(3));
    }

    @Test
    void bothAreOptionalAndPatchedIndependently() throws Exception {
        String id = idOf(create("").andExpect(jsonPath("$.benefits", empty()))
                .andExpect(jsonPath("$.bannerUrl").doesNotExist()));

        patchCompany(id, "{\"benefits\": [\"Formation\", \"Crèche\"], \"bannerUrl\": \"https://acme.test/b.png\"}")
                .andExpect(status().isOk()).andExpect(jsonPath("$.benefits", contains("Formation", "Crèche")));
        patchCompany(id, "{\"name\": \"Acme 2\"}").andExpect(status().isOk())
                .andExpect(jsonPath("$.benefits", contains("Formation", "Crèche")))
                .andExpect(jsonPath("$.bannerUrl").value("https://acme.test/b.png"));
        patchCompany(id, "{\"benefits\": null, \"bannerUrl\": null}").andExpect(status().isOk())
                .andExpect(jsonPath("$.benefits", empty()))
                .andExpect(jsonPath("$.bannerUrl").doesNotExist());
    }

    @Test
    void invalidValuesGet400WithFieldErrors() throws Exception {
        create(", \"bannerUrl\": \"javascript:alert(1)\", \"benefits\": [\"ok\", \" \", \"" + "b".repeat(61) + "\"]")
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.fieldErrors.bannerUrl").isNotEmpty())
                .andExpect(jsonPath("$.fieldErrors['benefits[1]']").isNotEmpty())
                .andExpect(jsonPath("$.fieldErrors['benefits[2]']").isNotEmpty());
        assertThat(companyRepository.count()).isZero();

        String id = idOf(create(""));
        StringBuilder tooMany = new StringBuilder("\"0\"");
        for (int i = 1; i <= 20; i++) {
            tooMany.append(", \"").append(i).append('"');
        }
        patchCompany(id, "{\"benefits\": [" + tooMany + "]}").andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.fieldErrors.benefits").isNotEmpty());
        patchCompany(id, "{\"benefits\": [null], \"bannerUrl\": \"ftp://acme.test\"}").andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.fieldErrors['benefits[0]']").isNotEmpty())
                .andExpect(jsonPath("$.fieldErrors.bannerUrl").isNotEmpty());
    }

    @Test
    void servicesFindTheCompaniesOfferingABenefitIgnoringCase() throws Exception {
        UUID acme = save("Acme", "Mutuelle", "Télétravail");
        UUID globex = save("Globex", "télétravail");
        save("Initech");

        mockMvc.perform(get("/internal/v1/companies/by-benefit").param("benefit", " TÉLÉTRAVAIL ")
                        .with(as(verifier, SERVICE_ID, "SERVICE")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$", containsInAnyOrder(acme.toString(), globex.toString())));
        mockMvc.perform(get("/internal/v1/companies/by-benefit").param("benefit", "Mutu")
                        .with(as(verifier, SERVICE_ID, "SERVICE")))
                .andExpect(status().isOk()).andExpect(jsonPath("$", empty()));
        mockMvc.perform(get("/internal/v1/companies/by-benefit").param("benefit", "Mutuelle")
                        .with(as(verifier, recruiter, "RECRUITER")))
                .andExpect(status().isForbidden());
    }

    private UUID save(String name, String... benefits) {
        return companyRepository.save(Company.builder().id(UUID.randomUUID()).name(name).sector("IT")
                .benefits(new ArrayList<>(List.of(benefits))).build()).getId();
    }
}
