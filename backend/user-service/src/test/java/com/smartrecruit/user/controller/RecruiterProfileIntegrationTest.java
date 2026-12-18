package com.smartrecruit.user.controller;

import com.smartrecruit.user.model.Company;
import com.smartrecruit.user.repository.CompanyRepository;
import com.smartrecruit.user.repository.DeletedCandidateRepository;
import com.smartrecruit.user.repository.RecruiterProfileRepository;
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
import static org.hamcrest.Matchers.nullValue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * BE-COMP-08 — recruiter profile: PUT/GET /api/v1/users/recruiters/me, GET /api/v1/users/recruiters/{id}
 * (phone hidden from candidates) and deletion with the account.
 */
@SpringBootTest
@AutoConfigureMockMvc
class RecruiterProfileIntegrationTest {

    private static final String ME = "/api/v1/users/recruiters/me";

    static final String FULL_PROFILE = """
            {
              "firstName": " Sami ",
              "lastName": "Haddad",
              "photoUrl": "https://cdn.example.com/sami.jpg",
              "jobTitle": "Responsable recrutement",
              "phone": "+216 71 000 111",
              "linkedinUrl": "https://www.linkedin.com/in/sami-haddad",
              "bio": "Je recrute les équipes tech de Carthage Fret."
            }
            """;

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private InternalIdentityVerifier verifier;

    @Autowired
    private RecruiterProfileRepository recruiterProfileRepository;

    @Autowired
    private DeletedCandidateRepository deletedRepository;

    @Autowired
    private CompanyRepository companyRepository;

    private final UUID recruiterId = UUID.randomUUID();

    @BeforeEach
    void setUp() {
        recruiterProfileRepository.deleteAll();
    }

    private ResultActions putMe(UUID id, String body) throws Exception {
        return mockMvc.perform(put(ME).with(as(verifier, id, "RECRUITER"))
                .contentType(MediaType.APPLICATION_JSON).content(body));
    }

    @Test
    void recruiterCreatesThenUpdatesTheirProfile() throws Exception {
        mockMvc.perform(get(ME).with(as(verifier, recruiterId, "RECRUITER"))).andExpect(status().isNotFound());

        putMe(recruiterId, FULL_PROFILE)
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.id").value(recruiterId.toString()))
                .andExpect(jsonPath("$.firstName").value("Sami"))
                .andExpect(jsonPath("$.jobTitle").value("Responsable recrutement"))
                .andExpect(jsonPath("$.phone").value("+216 71 000 111"))
                .andExpect(jsonPath("$.photoUrl").value("https://cdn.example.com/sami.jpg"))
                .andExpect(jsonPath("$.createdAt").exists());

        putMe(recruiterId, """
                {"firstName": "Sami", "lastName": "Haddad", "jobTitle": "DRH", "phone": "", "photoUrl": null}
                """)
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.jobTitle").value("DRH"))
                .andExpect(jsonPath("$.phone").value(nullValue()))
                .andExpect(jsonPath("$.photoUrl").value(nullValue()))
                .andExpect(jsonPath("$.bio").value(nullValue()));

        mockMvc.perform(get(ME).with(as(verifier, recruiterId, "RECRUITER")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.jobTitle").value("DRH"));
    }

    @Test
    void firstAndLastNameAreMandatoryAndFormatsChecked() throws Exception {
        putMe(recruiterId, """
                {"firstName": " ", "photoUrl": "javascript:alert(1)", "phone": "abc",
                 "linkedinUrl": "https://evil.example.com/in/x"}
                """)
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.fieldErrors.firstName").exists())
                .andExpect(jsonPath("$.fieldErrors.lastName").exists())
                .andExpect(jsonPath("$.fieldErrors.photoUrl").exists())
                .andExpect(jsonPath("$.fieldErrors.phone").exists())
                .andExpect(jsonPath("$.fieldErrors.linkedinUrl").exists());
        assertThat(recruiterProfileRepository.findById(recruiterId)).isEmpty();
    }

    @Test
    void onlyRecruitersHaveAProfileOfTheirOwn() throws Exception {
        mockMvc.perform(put(ME).with(as(verifier, UUID.randomUUID(), "CANDIDATE"))
                        .contentType(MediaType.APPLICATION_JSON).content(FULL_PROFILE))
                .andExpect(status().isForbidden());
        mockMvc.perform(get(ME).with(as(verifier, UUID.randomUUID(), "ADMIN"))).andExpect(status().isForbidden());
        mockMvc.perform(get(ME)).andExpect(status().isUnauthorized());
    }

    @Test
    void phoneIsHiddenFromCandidatesOnly() throws Exception {
        putMe(recruiterId, FULL_PROFILE).andExpect(status().isCreated());
        String path = "/api/v1/users/recruiters/{id}";

        mockMvc.perform(get(path, recruiterId).with(as(verifier, UUID.randomUUID(), "CANDIDATE")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.firstName").value("Sami"))
                .andExpect(jsonPath("$.jobTitle").value("Responsable recrutement"))
                .andExpect(jsonPath("$.linkedinUrl").value("https://www.linkedin.com/in/sami-haddad"))
                .andExpect(jsonPath("$.phone").value(nullValue()));
        mockMvc.perform(get(path, recruiterId).with(as(verifier, UUID.randomUUID(), "RECRUITER")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.phone").value("+216 71 000 111"));
        mockMvc.perform(get(path, recruiterId).with(as(verifier, UUID.randomUUID(), "ADMIN")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.phone").value("+216 71 000 111"));
        mockMvc.perform(get(path, UUID.randomUUID()).with(as(verifier, UUID.randomUUID(), "CANDIDATE")))
                .andExpect(status().isNotFound());
    }

    @Test
    void erasingTheRecruiterAccountDeletesTheProfileAndMembership() throws Exception {
        putMe(recruiterId, FULL_PROFILE).andExpect(status().isCreated());
        UUID colleague = UUID.randomUUID();
        UUID companyId = companyRepository.save(Company.builder().id(UUID.randomUUID()).name("Carthage Fret")
                .sector("Transport").members(new ArrayList<>(List.of(recruiterId, colleague))).build()).getId();

        mockMvc.perform(delete(ME).with(as(verifier, recruiterId, "RECRUITER"))).andExpect(status().isBadRequest());
        assertThat(recruiterProfileRepository.findById(recruiterId)).isPresent();

        mockMvc.perform(delete(ME + "?confirm=true").with(as(verifier, recruiterId, "RECRUITER")))
                .andExpect(status().isNoContent());

        assertThat(recruiterProfileRepository.findById(recruiterId)).isEmpty();
        assertThat(deletedRepository.existsById(recruiterId)).isTrue();
        mockMvc.perform(get("/api/v1/users/companies/me").with(as(verifier, colleague, "RECRUITER")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value(companyId.toString()))
                .andExpect(jsonPath("$.members.length()").value(1))
                .andExpect(jsonPath("$.members[0]").value(colleague.toString()));
        // A still-valid token cannot recreate the profile of an erased account.
        putMe(recruiterId, FULL_PROFILE).andExpect(status().isGone());
        mockMvc.perform(get("/api/v1/users/recruiters/{id}", recruiterId).with(as(verifier, colleague, "RECRUITER")))
                .andExpect(status().isNotFound());
    }
}
