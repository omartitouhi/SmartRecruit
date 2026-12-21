package com.smartrecruit.user.controller;

import com.smartrecruit.user.model.CandidateLanguage;
import com.smartrecruit.user.model.CandidateProfile;
import com.smartrecruit.user.model.CandidateSkill;
import com.smartrecruit.user.model.LanguageLevel;
import com.smartrecruit.user.model.SkillLevel;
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
import org.springframework.transaction.support.TransactionTemplate;

import java.util.List;
import java.util.UUID;

import static com.smartrecruit.user.support.GatewayIdentity.as;
import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * BE-USER-10 (skills with level and years) and BE-USER-11 (languages with a CEFR level), plain strings
 * still accepted from older callers.
 */
@SpringBootTest
@AutoConfigureMockMvc
class CandidateSkillsAndLanguagesIntegrationTest {

    private static final String ME = "/api/v1/users/candidates/me";
    private static final String IDENTITY = """
            "firstName": "Alice", "lastName": "Martin", "email": "alice@example.com"
            """;

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private InternalIdentityVerifier verifier;

    @Autowired
    private CandidateProfileRepository repository;

    @Autowired
    private TransactionTemplate transactionTemplate;

    private final UUID candidateId = UUID.randomUUID();

    @BeforeEach
    void cleanDatabase() {
        repository.deleteAll();
    }

    private ResultActions putProfile(String fields) throws Exception {
        return mockMvc.perform(put(ME).with(as(verifier, candidateId, "CANDIDATE"))
                .contentType(MediaType.APPLICATION_JSON).content("{" + IDENTITY + ", " + fields + "}"));
    }

    private ResultActions patchProfile(String body) throws Exception {
        return mockMvc.perform(patch(ME).with(as(verifier, candidateId, "CANDIDATE"))
                .contentType(MediaType.APPLICATION_JSON).content(body));
    }

    @Test
    void skillsAndLanguagesAreSavedWithTheirLevels() throws Exception {
        putProfile("""
                "skills": [{"name": " Java ", "level": "EXPERT", "years": 6}, "Docker",
                           {"name": "java", "level": "BEGINNER"}, {"name": "Kafka", "level": null}],
                "languages": [{"language": "Français", "level": "NATIVE"}, {"language": "Anglais", "level": "B2"},
                              "Arabe"]
                """)
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.skills.length()").value(3))
                .andExpect(jsonPath("$.skills[0].name").value("Java"))
                .andExpect(jsonPath("$.skills[0].level").value("EXPERT"))
                .andExpect(jsonPath("$.skills[0].years").value(6))
                .andExpect(jsonPath("$.skills[1].name").value("Docker"))
                .andExpect(jsonPath("$.skills[1].level").doesNotExist())
                .andExpect(jsonPath("$.skills[2].name").value("Kafka"))
                .andExpect(jsonPath("$.languages[0].level").value("NATIVE"))
                .andExpect(jsonPath("$.languages[1].language").value("Anglais"))
                .andExpect(jsonPath("$.languages[1].level").value("B2"))
                .andExpect(jsonPath("$.languages[2].language").value("Arabe"))
                .andExpect(jsonPath("$.languages[2].level").doesNotExist());

        transactionTemplate.executeWithoutResult(status -> {
            CandidateProfile saved = repository.findById(candidateId).orElseThrow();
            assertThat(saved.getSkills()).containsExactly(new CandidateSkill("Java", SkillLevel.EXPERT, 6),
                    CandidateSkill.of("Docker"), CandidateSkill.of("Kafka"));
            assertThat(saved.getLanguages()).containsExactly(new CandidateLanguage("Français", LanguageLevel.NATIVE),
                    new CandidateLanguage("Anglais", LanguageLevel.B2), CandidateLanguage.of("Arabe"));
        });
    }

    @Test
    void patchReplacesSkillsAndLanguagesWithLevels() throws Exception {
        putProfile("\"skills\": [\"Java\"], \"languages\": [\"Anglais\"]").andExpect(status().isCreated());

        patchProfile("""
                {"skills": [{"name": "Java", "level": "ADVANCED", "years": 3}],
                 "languages": [{"language": "Anglais", "level": "C1"}]}
                """)
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.skills[0].level").value("ADVANCED"))
                .andExpect(jsonPath("$.skills[0].years").value(3))
                .andExpect(jsonPath("$.languages[0].level").value("C1"));
    }

    @Test
    void unknownCefrLevelIsRejectedWith400() throws Exception {
        putProfile("\"languages\": [{\"language\": \"Anglais\", \"level\": \"B3\"}]")
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.fieldErrors['languages[0].level']").exists());
        patchProfile("{\"languages\": [{\"language\": \"Anglais\", \"level\": \"fluent\"}]}")
                .andExpect(status().isBadRequest());

        assertThat(repository.count()).isZero();
    }

    @Test
    void invalidSkillValuesAreRejectedWith400() throws Exception {
        putProfile("""
                "skills": [{"name": "Java", "level": "GURU"}, {"name": "Go", "years": 99}, {"name": " "}, null],
                "languages": [{"language": ""}]
                """)
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.fieldErrors['skills[0].level']").exists())
                .andExpect(jsonPath("$.fieldErrors['skills[1].years']").exists())
                .andExpect(jsonPath("$.fieldErrors['skills[2].name']").exists())
                .andExpect(jsonPath("$.fieldErrors['skills[3]']").exists())
                .andExpect(jsonPath("$.fieldErrors['languages[0].language']").exists());
    }

    @Test
    void rowsWrittenBeforeLevelsReadWithAnEmptyLevel() throws Exception {
        repository.save(CandidateProfile.builder().id(candidateId).firstName("Alice").lastName("Martin")
                .email("alice@example.com").skills(new java.util.ArrayList<>(List.of(CandidateSkill.of("Java"))))
                .languages(new java.util.ArrayList<>(List.of(CandidateLanguage.of("Anglais")))).build());

        mockMvc.perform(get(ME).with(as(verifier, candidateId, "CANDIDATE")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.skills[0].name").value("Java"))
                .andExpect(jsonPath("$.skills[0].level").doesNotExist())
                .andExpect(jsonPath("$.languages[0].language").value("Anglais"))
                .andExpect(jsonPath("$.languages[0].level").doesNotExist());
    }

    @Test
    void readinessCarriesTheSkillLevelsForTheMatching() throws Exception {
        putProfile("\"skills\": [{\"name\": \"Java\", \"level\": \"EXPERT\", \"years\": 6}, \"Docker\"]")
                .andExpect(status().isCreated());

        mockMvc.perform(get("/internal/v1/candidates/" + candidateId + "/readiness")
                        .with(as(verifier, new UUID(0, 0), "SERVICE")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.skills[0].name").value("Java"))
                .andExpect(jsonPath("$.skills[0].level").value("EXPERT"))
                .andExpect(jsonPath("$.skills[1].level").doesNotExist());
    }

    @Test
    void readinessCarriesTheLanguagesForTheMatching() throws Exception {
        putProfile("\"languages\": [{\"language\": \"Anglais\", \"level\": \"B2\"}, \"Arabe\"]")
                .andExpect(status().isCreated());

        mockMvc.perform(get("/internal/v1/candidates/" + candidateId + "/readiness")
                        .with(as(verifier, new UUID(0, 0), "SERVICE")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.languages.length()").value(2))
                .andExpect(jsonPath("$.languages[0].language").value("Anglais"))
                .andExpect(jsonPath("$.languages[0].level").value("B2"))
                .andExpect(jsonPath("$.languages[1].language").value("Arabe"))
                .andExpect(jsonPath("$.languages[1].level").doesNotExist());
    }
}
