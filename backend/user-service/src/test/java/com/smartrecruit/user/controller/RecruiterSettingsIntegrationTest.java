package com.smartrecruit.user.controller;

import com.smartrecruit.user.repository.RecruiterSettingsRepository;
import com.smartrecruit.user.security.InternalIdentityVerifier;
import com.smartrecruit.user.service.CandidateAccountDeletionService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;

import java.util.Collections;
import java.util.List;
import java.util.UUID;

import static com.smartrecruit.user.support.GatewayIdentity.as;
import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.contains;
import static org.hamcrest.Matchers.containsInAnyOrder;
import static org.hamcrest.Matchers.empty;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** BE-COMP-09 (signature, availability) and BE-COMP-10 (notifications, language, time zone). */
@SpringBootTest
@AutoConfigureMockMvc
class RecruiterSettingsIntegrationTest {

    private static final String MINE = "/api/v1/users/recruiters/me/settings";

    @Autowired
    private MockMvc mockMvc;
    @Autowired
    private InternalIdentityVerifier verifier;
    @Autowired
    private RecruiterSettingsRepository settings;
    @Autowired
    private CandidateAccountDeletionService deletionService;

    private final UUID recruiter = UUID.randomUUID();

    @BeforeEach
    void setUp() {
        settings.deleteAll();
    }

    private ResultActions save(String json) throws Exception {
        return mockMvc.perform(put(MINE).with(as(verifier, recruiter, "RECRUITER"))
                .contentType(MediaType.APPLICATION_JSON).content(json));
    }

    private ResultActions mine() throws Exception {
        return mockMvc.perform(get(MINE).with(as(verifier, recruiter, "RECRUITER"))).andExpect(status().isOk());
    }

    private ResultActions internal(UUID account, String role) throws Exception {
        return mockMvc.perform(get("/internal/v1/recruiters/{id}/settings", account).with(as(verifier, new UUID(0, 0), role)));
    }

    private static void expectDefaults(ResultActions answer) throws Exception {
        answer.andExpect(jsonPath("$.language").value("fr")).andExpect(jsonPath("$.timeZone").value("Europe/Paris"))
                .andExpect(jsonPath("$.availability", empty())).andExpect(jsonPath("$.mutedInApp", empty()))
                .andExpect(jsonPath("$.mutedEmail", empty())).andExpect(jsonPath("$.signature").isEmpty());
    }

    @Test
    void aRecruiterWithoutSettingsGetsTheDefaults() throws Exception {
        expectDefaults(mine());
        expectDefaults(internal(UUID.randomUUID(), "SERVICE").andExpect(status().isOk()));
    }

    @Test
    void savedSettingsAreReadByTheRecruiterAndTheServices() throws Exception {
        save("""
                {"signature": "  Sana, Acme ", "language": "en", "timeZone": " Africa/Tunis ",
                 "availability": [{"day": 1, "start": "09:00", "end": "12:30"}, {"day": 7, "start": "00:00", "end": "23:59"}],
                 "mutedInApp": ["JOB_EXPIRING"], "mutedEmail": ["APPLICATION_RECEIVED", "JOB_APPROVAL"]}""")
                .andExpect(status().isOk());

        for (ResultActions answer : List.of(mine(), internal(recruiter, "SERVICE"))) {
            answer.andExpect(jsonPath("$.signature").value("Sana, Acme")).andExpect(jsonPath("$.language").value("en"))
                    .andExpect(jsonPath("$.timeZone").value("Africa/Tunis"))
                    .andExpect(jsonPath("$.availability[*].start", contains("09:00", "00:00")))
                    .andExpect(jsonPath("$.availability[1].day").value(7))
                    .andExpect(jsonPath("$.mutedInApp", contains("JOB_EXPIRING")))
                    .andExpect(jsonPath("$.mutedEmail", containsInAnyOrder("APPLICATION_RECEIVED", "JOB_APPROVAL")))
                    // The validation helpers are not part of the contract.
                    .andExpect(jsonPath("$.knownTimeZone").doesNotExist())
                    .andExpect(jsonPath("$.availability[0].ordered").doesNotExist());
        }
    }

    @Test
    void savingReplacesEverythingAndTheAbsentGoesBackToItsDefault() throws Exception {
        save("{\"signature\": \"Sana\", \"language\": \"en\", \"mutedEmail\": [\"JOB_EXPIRING\"], \"timeZone\": \"Africa/Tunis\"}")
                .andExpect(status().isOk());
        save("{\"signature\": \" \", \"timeZone\": \"\"}").andExpect(status().isOk());
        expectDefaults(mine());
    }

    @Test
    void invalidSettingsAreRefusedAndNothingIsSaved() throws Exception {
        save("{\"signature\": \"" + "x".repeat(501) + "\", \"language\": \"de\"}").andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.fieldErrors.signature").isNotEmpty())
                .andExpect(jsonPath("$.fieldErrors.language").isNotEmpty());
        save("{\"mutedInApp\": [\"SPAM\"]}").andExpect(status().isBadRequest());
        save("{\"mutedEmail\": [null]}").andExpect(status().isBadRequest());
        save("{\"timeZone\": \"Mars/Olympus\"}").andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.fieldErrors.knownTimeZone").value("Fuseau horaire inconnu"));
        assertThat(settings.count()).isZero();
    }

    @Test
    void invalidTimeSlotsAreRefused() throws Exception {
        for (String slot : List.of("null",
                "{\"day\": 0, \"start\": \"09:00\", \"end\": \"10:00\"}",
                "{\"day\": 8, \"start\": \"09:00\", \"end\": \"10:00\"}",
                "{\"day\": 1, \"start\": \"9:00\", \"end\": \"10:00\"}",
                "{\"day\": 1, \"start\": \"09:00\", \"end\": \"24:00\"}",
                "{\"day\": 1, \"start\": \"10:00\", \"end\": \"10:00\"}",
                "{\"day\": 1, \"start\": \"11:00\", \"end\": \"10:00\"}",
                "{\"day\": 1, \"end\": \"10:00\"}",
                "{\"day\": 1, \"start\": \"10:00\"}")) {
            save("{\"availability\": [" + slot + "]}").andExpect(status().isBadRequest());
        }
        String slot = "{\"day\": 1, \"start\": \"09:00\", \"end\": \"10:00\"}";
        save("{\"availability\": [" + String.join(",", Collections.nCopies(22, slot)) + "]}").andExpect(status().isBadRequest());
        assertThat(settings.count()).isZero();
    }

    @Test
    void settingsArePrivateToTheRecruiter() throws Exception {
        internal(recruiter, "RECRUITER").andExpect(status().isForbidden());
        mockMvc.perform(get(MINE).with(as(verifier, recruiter, "CANDIDATE"))).andExpect(status().isForbidden());
        mockMvc.perform(get(MINE)).andExpect(status().isUnauthorized());
    }

    @Test
    void aDeletedAccountLosesItsSettingsAndCannotSaveNewOnes() throws Exception {
        save("{\"signature\": \"Sana\"}").andExpect(status().isOk());
        deletionService.deleteAccount(recruiter);
        assertThat(settings.existsById(recruiter)).isFalse();
        save("{\"signature\": \"Sana\"}").andExpect(status().is4xxClientError());
        assertThat(settings.existsById(recruiter)).isFalse();
    }
}
