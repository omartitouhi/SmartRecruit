package com.smartrecruit.user.controller;

import com.smartrecruit.user.model.CandidateProfile;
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

import static com.smartrecruit.user.controller.CandidateProfileCreateIntegrationTest.FULL_PROFILE;
import static com.smartrecruit.user.support.GatewayIdentity.as;
import static org.hamcrest.Matchers.contains;
import static org.hamcrest.Matchers.empty;
import static org.hamcrest.Matchers.nullValue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * BE-USER-13 — job preferences and availability: PUT /api/v1/users/candidates/me/preferences, the
 * recruiter view and GET /internal/v1/candidates/{id}/preferences.
 */
@SpringBootTest
@AutoConfigureMockMvc
class CandidatePreferencesIntegrationTest {

    private static final String ME = "/api/v1/users/candidates/me";

    static final String PREFERENCES = """
            {
              "targetTitles": [" Développeuse backend ", "Ingénieure Java", "Ingénieure Java"],
              "contractTypes": ["CDI", "FREELANCE", "CDI"],
              "expectedSalary": 3500,
              "remote": ["HYBRID", "REMOTE"],
              "locations": ["Tunis", " Sousse "],
              "willingToRelocate": true,
              "availability": "ACTIVE",
              "availableFrom": "2027-01-04",
              "noticePeriodWeeks": 4
            }
            """;

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private InternalIdentityVerifier verifier;

    @Autowired
    private CandidateProfileRepository profileRepository;

    private final UUID candidateId = UUID.randomUUID();

    @BeforeEach
    void createProfile() throws Exception {
        mockMvc.perform(put(ME).with(as(verifier, candidateId, "CANDIDATE"))
                        .contentType(MediaType.APPLICATION_JSON).content(FULL_PROFILE))
                .andExpect(status().isCreated());
    }

    private ResultActions savePreferences(UUID id, String body) throws Exception {
        return mockMvc.perform(put(ME + "/preferences").with(as(verifier, id, "CANDIDATE"))
                .contentType(MediaType.APPLICATION_JSON).content(body));
    }

    @Test
    void newProfileHasEmptyPreferences() throws Exception {
        mockMvc.perform(get(ME).with(as(verifier, candidateId, "CANDIDATE")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.preferences.targetTitles", empty()))
                .andExpect(jsonPath("$.preferences.contractTypes", empty()))
                .andExpect(jsonPath("$.preferences.remote", empty()))
                .andExpect(jsonPath("$.preferences.locations", empty()))
                .andExpect(jsonPath("$.preferences.willingToRelocate").value(false))
                .andExpect(jsonPath("$.preferences.availability").value(nullValue()));
    }

    @Test
    void candidateSavesPreferencesTrimmedAndDeduplicated() throws Exception {
        savePreferences(candidateId, PREFERENCES)
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.lastName").value("Martin"))
                .andExpect(jsonPath("$.preferences.targetTitles", contains("Développeuse backend", "Ingénieure Java")))
                .andExpect(jsonPath("$.preferences.contractTypes", contains("CDI", "FREELANCE")))
                .andExpect(jsonPath("$.preferences.expectedSalary").value(3500))
                .andExpect(jsonPath("$.preferences.remote", contains("HYBRID", "REMOTE")))
                .andExpect(jsonPath("$.preferences.locations", contains("Tunis", "Sousse")))
                .andExpect(jsonPath("$.preferences.willingToRelocate").value(true))
                .andExpect(jsonPath("$.preferences.availability").value("ACTIVE"))
                .andExpect(jsonPath("$.preferences.availableFrom").value("2027-01-04"))
                .andExpect(jsonPath("$.preferences.noticePeriodWeeks").value(4));

        // The profile PUT (identity, skills...) leaves the preferences alone.
        mockMvc.perform(put(ME).with(as(verifier, candidateId, "CANDIDATE"))
                        .contentType(MediaType.APPLICATION_JSON).content(FULL_PROFILE))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.preferences.availability").value("ACTIVE"));
    }

    @Test
    void emptyBodyClearsPreferences() throws Exception {
        savePreferences(candidateId, PREFERENCES).andExpect(status().isOk());

        savePreferences(candidateId, "{}")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.preferences.targetTitles", empty()))
                .andExpect(jsonPath("$.preferences.expectedSalary").value(nullValue()))
                .andExpect(jsonPath("$.preferences.willingToRelocate").value(false))
                .andExpect(jsonPath("$.preferences.availability").value(nullValue()));
    }

    @Test
    void invalidPreferencesAreRejected() throws Exception {
        savePreferences(candidateId, """
                {"expectedSalary": -1, "noticePeriodWeeks": 60, "targetTitles": [" "],
                 "locations": ["a","b","c","d","e","f","g","h","i","j","k"]}
                """)
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.fieldErrors.expectedSalary").exists())
                .andExpect(jsonPath("$.fieldErrors.noticePeriodWeeks").exists())
                .andExpect(jsonPath("$.fieldErrors['targetTitles[0]']").exists())
                .andExpect(jsonPath("$.fieldErrors.locations").exists());
        savePreferences(candidateId, "{\"availability\": \"SOMETIMES\"}").andExpect(status().isBadRequest());
        savePreferences(candidateId, "{\"contractTypes\": [\"INTERIM\"]}").andExpect(status().isBadRequest());
    }

    @Test
    void preferencesNeedAProfileAndTheCandidateRole() throws Exception {
        savePreferences(UUID.randomUUID(), PREFERENCES).andExpect(status().isNotFound());
        mockMvc.perform(put(ME + "/preferences").with(as(verifier, UUID.randomUUID(), "RECRUITER"))
                        .contentType(MediaType.APPLICATION_JSON).content(PREFERENCES))
                .andExpect(status().isForbidden());
    }

    @Test
    void recruiterSeesTheAvailability() throws Exception {
        savePreferences(candidateId, PREFERENCES).andExpect(status().isOk());

        mockMvc.perform(get("/api/v1/users/candidates/{id}", candidateId).with(as(verifier, UUID.randomUUID(), "RECRUITER")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.preferences.availability").value("ACTIVE"))
                .andExpect(jsonPath("$.preferences.availableFrom").value("2027-01-04"))
                .andExpect(jsonPath("$.preferences.noticePeriodWeeks").value(4));
    }

    @Test
    void aiServiceReadsThePreferences() throws Exception {
        savePreferences(candidateId, PREFERENCES).andExpect(status().isOk());

        mockMvc.perform(get("/internal/v1/candidates/{id}/preferences", candidateId)
                        .with(as(verifier, new UUID(0, 0), "SERVICE")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.targetTitles", contains("Développeuse backend", "Ingénieure Java")))
                .andExpect(jsonPath("$.contractTypes", contains("CDI", "FREELANCE")))
                .andExpect(jsonPath("$.remote", contains("HYBRID", "REMOTE")))
                .andExpect(jsonPath("$.availability").value("ACTIVE"));
        mockMvc.perform(get("/internal/v1/candidates/{id}/preferences", UUID.randomUUID())
                        .with(as(verifier, new UUID(0, 0), "SERVICE")))
                .andExpect(status().isNotFound());
        mockMvc.perform(get("/internal/v1/candidates/{id}/preferences", candidateId)
                        .with(as(verifier, UUID.randomUUID(), "RECRUITER")))
                .andExpect(status().isForbidden());
    }

    @Test
    void profilesSavedBeforePreferencesExistedReadAsEmpty() throws Exception {
        UUID legacy = profileRepository.save(CandidateProfile.builder().id(UUID.randomUUID())
                .firstName("Old").lastName("Row").email("old@example.com").build()).getId();

        mockMvc.perform(get("/internal/v1/candidates/{id}/preferences", legacy)
                        .with(as(verifier, new UUID(0, 0), "SERVICE")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.willingToRelocate").value(false))
                .andExpect(jsonPath("$.availability").value(nullValue()));
    }
}
