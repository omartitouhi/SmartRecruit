package com.smartrecruit.user.controller;

import com.smartrecruit.user.repository.CandidateProfileRepository;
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
import static org.hamcrest.Matchers.contains;
import static org.hamcrest.Matchers.containsInAnyOrder;
import static org.hamcrest.Matchers.empty;
import static org.hamcrest.Matchers.hasSize;
import static org.hamcrest.Matchers.nullValue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** BE-USER-06: talent search among the candidates who opted in. */
@SpringBootTest
@AutoConfigureMockMvc
class CandidateSearchIntegrationTest {

    private static final String ME = "/api/v1/users/candidates/me";
    private static final String SEARCH = "/api/v1/users/candidates/search";

    @Autowired
    private MockMvc mockMvc;
    @Autowired
    private InternalIdentityVerifier verifier;
    @Autowired
    private CandidateProfileRepository repository;

    @BeforeEach
    void cleanDatabase() {
        repository.deleteAll();
    }

    private UUID candidate(String firstName, String location, String skills) throws Exception {
        UUID id = UUID.randomUUID();
        mockMvc.perform(put(ME).with(as(verifier, id, "CANDIDATE")).contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"firstName": "%s", "lastName": "Test", "email": "%s@example.com", "phone": "+216 20 123 456",
                                 "location": "%s", "skills": %s, "experiences": [], "education": [], "languages": []}
                                """.formatted(firstName, firstName, location, skills)))
                .andExpect(status().isCreated());
        return id;
    }

    private void visibility(UUID id, boolean location, boolean searchable) throws Exception {
        mockMvc.perform(put(ME + "/visibility").with(as(verifier, id, "CANDIDATE")).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"phone\": true, \"location\": %s, \"expectedSalary\": true, \"searchable\": %s}"
                                .formatted(location, searchable)))
                .andExpect(status().isOk());
    }

    private UUID searchable(String firstName, String location, String skills) throws Exception {
        UUID id = candidate(firstName, location, skills);
        visibility(id, true, true);
        return id;
    }

    private ResultActions search(String... params) throws Exception {
        var request = get(SEARCH).with(as(verifier, UUID.randomUUID(), "RECRUITER"));
        for (int i = 0; i < params.length; i += 2) {
            request.param(params[i], params[i + 1]);
        }
        return mockMvc.perform(request);
    }

    @Test
    void onlyCandidatesWhoOptedInAreListedUntilTheyOptOut() throws Exception {
        UUID id = candidate("Alice", "Tunis", "[\"Java\"]");
        search().andExpect(status().isOk()).andExpect(jsonPath("$.content", empty()));

        visibility(id, true, true);
        search().andExpect(jsonPath("$.content", hasSize(1)))
                .andExpect(jsonPath("$.content[0].id").value(id.toString()))
                .andExpect(jsonPath("$.content[0].skills[0].name").value("Java"))
                // Contact details stay on the audited profile view.
                .andExpect(jsonPath("$.content[0].email").doesNotExist())
                .andExpect(jsonPath("$.content[0].phone").doesNotExist());

        visibility(id, true, false);
        search().andExpect(jsonPath("$.content", empty()));
    }

    @Test
    void aDeletedAccountLeavesTheSearch() throws Exception {
        UUID id = searchable("Alice", "Tunis", "[\"Java\"]");
        mockMvc.perform(delete(ME).param("confirm", "true").with(as(verifier, id, "CANDIDATE")))
                .andExpect(status().isNoContent());
        search().andExpect(jsonPath("$.content", empty()));
    }

    @Test
    void filtersBySkillsLevelAndCity() throws Exception {
        searchable("Alice", "Tunis", "[{\"name\": \"Java\", \"level\": \"EXPERT\"}, {\"name\": \"Docker\", \"level\": \"BEGINNER\"}]");
        searchable("Bilel", "Sfax", "[{\"name\": \"Java\", \"level\": \"INTERMEDIATE\"}]");
        searchable("Chiraz", "La Marsa, Tunis", "[\"Docker\"]");

        search("skills", "java").andExpect(jsonPath("$.content[*].firstName", containsInAnyOrder("Alice", "Bilel")));
        search("skills", "Java, docker").andExpect(jsonPath("$.content[*].firstName", contains("Alice")));
        search("skills", "Java", "minLevel", "ADVANCED").andExpect(jsonPath("$.content[*].firstName", contains("Alice")));
        search("skills", "Docker", "minLevel", "BEGINNER").andExpect(jsonPath("$.content[*].firstName", contains("Alice")));
        search("minLevel", "INTERMEDIATE").andExpect(jsonPath("$.content[*].firstName", containsInAnyOrder("Alice", "Bilel")));
        search("location", "tunis").andExpect(jsonPath("$.content[*].firstName", containsInAnyOrder("Alice", "Chiraz")));
        search("location", "%").andExpect(jsonPath("$.content", empty()));
    }

    @Test
    void aHiddenCityIsNeitherShownNorGuessableWithTheFilter() throws Exception {
        UUID id = candidate("Alice", "Tunis", "[\"Java\"]");
        visibility(id, false, true);
        search().andExpect(jsonPath("$.content", hasSize(1))).andExpect(jsonPath("$.content[0].location").value(nullValue()));
        search("location", "Tunis").andExpect(jsonPath("$.content", empty()));
    }

    @Test
    void resultsArePagedLastUpdatedFirst() throws Exception {
        for (String name : new String[]{"Alice", "Bilel", "Chiraz"}) {
            searchable(name, "Tunis", "[\"Java\"]");
            Thread.sleep(5);
        }
        search("size", "2").andExpect(jsonPath("$.content[*].firstName", contains("Chiraz", "Bilel")))
                .andExpect(jsonPath("$.totalElements").value(3)).andExpect(jsonPath("$.totalPages").value(2));
        search("size", "2", "page", "1").andExpect(jsonPath("$.content[*].firstName", contains("Alice")));
        search("size", "5000", "page", "-1").andExpect(jsonPath("$.size").value(50)).andExpect(jsonPath("$.page").value(0));
    }

    @Test
    void refusesCandidatesAndInvalidFilters() throws Exception {
        mockMvc.perform(get(SEARCH).with(as(verifier, UUID.randomUUID(), "CANDIDATE"))).andExpect(status().isForbidden());
        search("minLevel", "GURU").andExpect(status().isBadRequest());
        search("skills", "a,b,c,d,e,f,g,h,i,j,k").andExpect(status().isBadRequest());
    }
}
