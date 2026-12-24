package com.smartrecruit.user.controller;

import com.jayway.jsonpath.JsonPath;
import com.smartrecruit.user.model.Company;
import com.smartrecruit.user.repository.CandidateProfileRepository;
import com.smartrecruit.user.repository.CompanyRepository;
import com.smartrecruit.user.repository.TalentEntryRepository;
import com.smartrecruit.user.repository.TalentListRepository;
import com.smartrecruit.user.security.InternalIdentityVerifier;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;

import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

import static com.smartrecruit.user.support.GatewayIdentity.as;
import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.contains;
import static org.hamcrest.Matchers.empty;
import static org.hamcrest.Matchers.hasSize;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.request;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** BE-COMP-07: talent pool shared by the members of a company; BE-REC-02: candidates ranked by job-service. */
@SpringBootTest
@AutoConfigureMockMvc
class TalentPoolIntegrationTest {

    private static final String ME = "/api/v1/users/candidates/me";
    private static final String LISTS = "/api/v1/users/talent-lists";
    private static final String INTERNAL = "/internal/v1/candidates/searchable";

    @Autowired
    private MockMvc mockMvc;
    @Autowired
    private InternalIdentityVerifier verifier;
    @Autowired
    private CandidateProfileRepository profiles;
    @Autowired
    private CompanyRepository companies;
    @Autowired
    private TalentListRepository lists;
    @Autowired
    private TalentEntryRepository entries;

    private final UUID recruiter = UUID.randomUUID();
    private final UUID colleague = UUID.randomUUID();
    private final UUID stranger = UUID.randomUUID();
    private UUID alice;

    @BeforeEach
    void setUp() throws Exception {
        entries.deleteAll();
        lists.deleteAll();
        profiles.deleteAll();
        companies.deleteAll();
        company("Acme", recruiter, colleague);
        company("Globex", stranger);
        alice = candidate("Alice", true);
    }

    private void company(String name, UUID... members) {
        companies.save(Company.builder().id(UUID.randomUUID()).name(name).sector("IT").members(new ArrayList<>(List.of(members))).build());
    }

    private ResultActions call(HttpMethod method, String url, UUID user, String role, String body) throws Exception {
        var request = request(method, url).with(as(verifier, user, role));
        return mockMvc.perform(body == null ? request : request.contentType(MediaType.APPLICATION_JSON).content(body));
    }

    private ResultActions recruiter(HttpMethod method, String url, String body) throws Exception {
        return call(method, url, recruiter, "RECRUITER", body);
    }

    private UUID candidate(String firstName, boolean searchable) throws Exception {
        UUID id = UUID.randomUUID();
        call(HttpMethod.PUT, ME, id, "CANDIDATE", """
                {"firstName": "%s", "lastName": "Test", "email": "%s@example.com", "location": "Tunis", "skills": ["Java"],
                 "experiences": [], "education": [], "languages": []}""".formatted(firstName, firstName)).andExpect(status().isCreated());
        visible(id, searchable);
        return id;
    }

    private void visible(UUID id, boolean searchable) throws Exception {
        call(HttpMethod.PUT, ME + "/visibility", id, "CANDIDATE",
                "{\"phone\": true, \"location\": true, \"expectedSalary\": true, \"searchable\": %s}".formatted(searchable))
                .andExpect(status().isOk());
    }

    private String createList(String name) throws Exception {
        String json = recruiter(HttpMethod.POST, LISTS, "{\"name\": \"%s\"}".formatted(name)).andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString();
        return LISTS + "/" + JsonPath.read(json, "$.id");
    }

    private void add(String list, UUID candidate, String tags) throws Exception {
        recruiter(HttpMethod.PUT, list + "/candidates/" + candidate, "{\"tags\": %s}".formatted(tags)).andExpect(status().isNoContent());
    }

    @Test
    void listsAreSharedWithTheTeamAndHiddenFromOtherCompanies() throws Exception {
        String list = createList(" Backend ");
        add(list, alice, "[\"Java\", \" senior \", \"JAVA\"]");

        call(HttpMethod.GET, LISTS, colleague, "RECRUITER", null).andExpect(jsonPath("$", hasSize(1)))
                .andExpect(jsonPath("$[0].name").value("Backend")).andExpect(jsonPath("$[0].candidates").value(1))
                .andExpect(jsonPath("$[0].tags", contains("Java", "senior")));
        call(HttpMethod.GET, list + "/candidates", colleague, "RECRUITER", null)
                .andExpect(jsonPath("$[0].candidate.firstName").value("Alice"))
                .andExpect(jsonPath("$[0].candidate.email").doesNotExist())
                .andExpect(jsonPath("$[0].tags", contains("Java", "senior")));

        call(HttpMethod.GET, LISTS, stranger, "RECRUITER", null).andExpect(jsonPath("$", empty()));
        call(HttpMethod.GET, list + "/candidates", stranger, "RECRUITER", null).andExpect(status().isNotFound());
        call(HttpMethod.DELETE, list, stranger, "RECRUITER", null).andExpect(status().isNotFound());
        call(HttpMethod.GET, LISTS, UUID.randomUUID(), "RECRUITER", null).andExpect(status().isForbidden());
        call(HttpMethod.GET, LISTS, alice, "CANDIDATE", null).andExpect(status().isForbidden());
    }

    @Test
    void anEntryIsUpdatedThenRemovedAndAListRenamedThenDeleted() throws Exception {
        String list = createList("Backend");
        add(list, alice, "[\"Java\"]");
        add(list, alice, "[]");
        recruiter(HttpMethod.GET, list + "/candidates", null).andExpect(jsonPath("$", hasSize(1))).andExpect(jsonPath("$[0].tags", empty()));

        recruiter(HttpMethod.DELETE, list + "/candidates/" + alice, null).andExpect(status().isNoContent());
        recruiter(HttpMethod.DELETE, list + "/candidates/" + alice, null).andExpect(status().isNoContent());
        recruiter(HttpMethod.GET, list + "/candidates", null).andExpect(jsonPath("$", empty()));

        add(list, alice, "[]");
        recruiter(HttpMethod.PATCH, list, "{\"name\": \"Java\"}").andExpect(status().isNoContent());
        recruiter(HttpMethod.GET, LISTS, null).andExpect(jsonPath("$[0].name").value("Java"));
        recruiter(HttpMethod.DELETE, list, null).andExpect(status().isNoContent());
        assertThat(entries.count()).isZero();
    }

    @Test
    void aCandidateWhoOptsOutOrLeavesIsRemoved() throws Exception {
        String list = createList("Backend");
        UUID bilel = candidate("Bilel", true);
        add(list, alice, "[\"Java\"]");
        add(list, bilel, "[]");

        visible(alice, false);
        recruiter(HttpMethod.GET, list + "/candidates", null).andExpect(jsonPath("$[*].candidate.firstName", contains("Bilel")));
        visible(alice, true);
        recruiter(HttpMethod.GET, list + "/candidates", null).andExpect(jsonPath("$", hasSize(1)));

        call(HttpMethod.DELETE, ME + "?confirm=true", bilel, "CANDIDATE", null).andExpect(status().isNoContent());
        assertThat(entries.count()).isZero();
    }

    @Test
    void refusesUnfindableCandidatesAndInvalidRequests() throws Exception {
        String list = createList("Backend");
        UUID hidden = candidate("Chiraz", false);
        for (UUID unknown : List.of(hidden, UUID.randomUUID())) {
            recruiter(HttpMethod.PUT, list + "/candidates/" + unknown, "{\"tags\": []}").andExpect(status().isNotFound());
        }
        recruiter(HttpMethod.PUT, list + "/candidates/" + alice, "{}").andExpect(status().isBadRequest());
        recruiter(HttpMethod.PUT, list + "/candidates/" + alice, "{\"tags\": [\" \"]}").andExpect(status().isBadRequest());
        recruiter(HttpMethod.POST, LISTS, "{\"name\": \" \"}").andExpect(status().isBadRequest());
        for (int i = 1; i < 50; i++) {
            createList("Liste " + i);
        }
        recruiter(HttpMethod.POST, LISTS, "{\"name\": \"De trop\"}").andExpect(status().isConflict());
    }

    @Test
    void theDataExportNamesTheCompaniesButNotTheirTags() throws Exception {
        add(createList("Backend"), alice, "[\"à surveiller\"]");
        call(HttpMethod.GET, ME + "/export", alice, "CANDIDATE", null).andExpect(status().isOk())
                .andExpect(jsonPath("$.talentPools", hasSize(1))).andExpect(jsonPath("$.talentPools[0].company").value("Acme"))
                .andExpect(jsonPath("$.talentPools[0].tags").doesNotExist());
    }

    @Test
    void jobServiceReadsTheFindableCandidates() throws Exception {
        UUID hidden = candidate("Chiraz", false);
        UUID service = new UUID(0, 0);
        call(HttpMethod.GET, INTERNAL + "?companyId=" + UUID.randomUUID(), service, "SERVICE", null)
                .andExpect(jsonPath("$", contains(alice.toString())));
        call(HttpMethod.GET, INTERNAL + "/profiles?companyId=" + UUID.randomUUID() + "&ids=" + alice + "," + hidden, service, "SERVICE", null)
                .andExpect(jsonPath("$", hasSize(1))).andExpect(jsonPath("$[0].firstName").value("Alice"));
        call(HttpMethod.GET, INTERNAL + "?companyId=" + UUID.randomUUID(), recruiter, "RECRUITER", null).andExpect(status().isForbidden());
    }
}
