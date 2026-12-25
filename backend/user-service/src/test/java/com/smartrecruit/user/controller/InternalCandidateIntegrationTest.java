package com.smartrecruit.user.controller;

import com.smartrecruit.user.model.CandidateProfile;
import com.smartrecruit.user.model.CvAnalysisStatus;
import com.smartrecruit.user.repository.CandidateProfileRepository;
import com.smartrecruit.user.security.InternalIdentityVerifier;
import com.smartrecruit.user.model.Education;
import com.smartrecruit.user.model.Experience;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;

import java.time.Instant;
import java.time.YearMonth;
import java.util.List;
import java.util.UUID;
import java.util.stream.Collectors;
import java.util.stream.IntStream;

import static com.smartrecruit.user.support.GatewayIdentity.as;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * GET /internal/v1/candidates/{id}/readiness — used by application-service before an application.
 */
@SpringBootTest
@AutoConfigureMockMvc
class InternalCandidateIntegrationTest {

    private static final UUID SERVICE_ID = new UUID(0, 0);

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private InternalIdentityVerifier verifier;

    @Autowired
    private CandidateProfileRepository profileRepository;

    private UUID saveProfile(String firstName, String lastName, String email, String cvKey,
                             CvAnalysisStatus status, Instant parsedAt) {
        return profileRepository.save(CandidateProfile.builder().id(UUID.randomUUID())
                .firstName(firstName).lastName(lastName).email(email)
                .cvStorageKey(cvKey).cvAnalysisStatus(status).cvParsedAt(parsedAt).build()).getId();
    }

    private org.springframework.test.web.servlet.ResultActions readiness(UUID id) throws Exception {
        return mockMvc.perform(get("/internal/v1/candidates/" + id + "/readiness")
                .with(as(verifier, SERVICE_ID, "SERVICE")));
    }

    @Test
    void completeProfileWithAnalysedCv() throws Exception {
        Instant parsedAt = Instant.parse("2026-03-01T10:00:00Z");
        UUID id = saveProfile("Alice", "Martin", "alice@example.com", "key", CvAnalysisStatus.DONE, parsedAt);

        readiness(id).andExpect(status().isOk())
                .andExpect(jsonPath("$.profileComplete").value(true))
                .andExpect(jsonPath("$.hasCv").value(true))
                .andExpect(jsonPath("$.cvAnalysisStatus").value("DONE"))
                .andExpect(jsonPath("$.cvParsedAt").value("2026-03-01T10:00:00Z"));
    }

    @Test
    void profileWithoutCvIsNotReadyToApply() throws Exception {
        UUID id = saveProfile("Alice", "Martin", "alice@example.com", null, null, null);

        readiness(id).andExpect(status().isOk())
                .andExpect(jsonPath("$.profileComplete").value(true))
                .andExpect(jsonPath("$.hasCv").value(false))
                .andExpect(jsonPath("$.cvAnalysisStatus").value("NONE"))
                .andExpect(jsonPath("$.cvParsedAt").doesNotExist());
    }

    @Test
    void cvBeingAnalysedOrFailedStillCountsAsACv() throws Exception {
        readiness(saveProfile("A", "B", "a@b.test", "key", CvAnalysisStatus.PENDING, null))
                .andExpect(jsonPath("$.hasCv").value(true))
                .andExpect(jsonPath("$.cvAnalysisStatus").value("PENDING"));
        readiness(saveProfile("A", "B", "a@b.test", "key", CvAnalysisStatus.FAILED, null))
                .andExpect(jsonPath("$.hasCv").value(true))
                .andExpect(jsonPath("$.cvAnalysisStatus").value("FAILED"));
    }

    @Test
    void blankNameOrEmailMeansTheProfileIsIncomplete() throws Exception {
        readiness(saveProfile(" ", "Martin", "alice@example.com", null, null, null))
                .andExpect(jsonPath("$.profileComplete").value(false));
        readiness(saveProfile("Alice", "", "alice@example.com", null, null, null))
                .andExpect(jsonPath("$.profileComplete").value(false));
        readiness(saveProfile("Alice", "Martin", " ", null, null, null))
                .andExpect(jsonPath("$.profileComplete").value(false));
    }

    @Test
    void unknownCandidateIs404() throws Exception {
        readiness(UUID.randomUUID()).andExpect(status().isNotFound());
    }

    @Test
    void isReservedToBackendServices() throws Exception {
        UUID id = saveProfile("Alice", "Martin", "alice@example.com", null, null, null);

        for (String role : new String[]{"CANDIDATE", "RECRUITER", "ADMIN"}) {
            mockMvc.perform(get("/internal/v1/candidates/" + id + "/readiness").with(as(verifier, id, role)))
                    .andExpect(status().isForbidden());
        }
        mockMvc.perform(get("/internal/v1/candidates/" + id + "/readiness")).andExpect(status().isUnauthorized());
    }

    private org.springframework.test.web.servlet.ResultActions groups(String ids, String role) throws Exception {
        return mockMvc.perform(post("/internal/v1/candidates/groups").contentType(MediaType.APPLICATION_JSON).content(ids)
                .with(as(verifier, SERVICE_ID, role)));
    }

    @Test
    void groupsAreBandsWithoutAnythingElseOfTheProfile() throws Exception {
        UUID full = profileRepository.save(CandidateProfile.builder().id(UUID.randomUUID()).firstName("Alice").lastName("Martin")
                .email("alice@example.com").location("Sfax, Tunisie")
                .education(List.of(new Education("Licence", "FST", 2015), new Education("Master", "ESPRIT", 2017)))
                .experiences(List.of(new Experience("Dev", "Acme", YearMonth.of(2015, 1), YearMonth.of(2018, 1), null)))
                .build()).getId();
        UUID empty = saveProfile("Bob", "Durand", "bob@example.com", null, null, null);
        UUID deleted = UUID.randomUUID();

        groups("[\"%s\",\"%s\",\"%s\"]".formatted(full, empty, deleted), "SERVICE").andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(2))
                .andExpect(jsonPath("$['" + full + "'].length()").value(3))
                .andExpect(jsonPath("$['" + full + "'].education").value("BAC_5"))
                .andExpect(jsonPath("$['" + full + "'].location").value("Sfax"))
                .andExpect(jsonPath("$['" + full + "'].experience").value("FROM_2_TO_5"))
                .andExpect(jsonPath("$['" + empty + "'].education").doesNotExist());
        groups("[]", "SERVICE").andExpect(status().isOk()).andExpect(jsonPath("$.length()").value(0));
        groups("[]", "RECRUITER").andExpect(status().isForbidden());
        String tooMany = IntStream.rangeClosed(0, InternalCandidateController.MAX_GROUP_IDS)
                .mapToObj(i -> "\"" + UUID.randomUUID() + "\"").collect(Collectors.joining(",", "[", "]"));
        groups(tooMany, "SERVICE").andExpect(status().isBadRequest());
    }
}
