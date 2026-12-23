package com.smartrecruit.user.controller;

import com.jayway.jsonpath.JsonPath;
import com.smartrecruit.user.model.CandidateProfile;
import com.smartrecruit.user.repository.CandidatePhotoRepository;
import com.smartrecruit.user.repository.CandidateProfileRepository;
import com.smartrecruit.user.security.InternalIdentityVerifier;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;

import javax.imageio.ImageIO;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.UUID;
import java.util.stream.Collectors;
import java.util.stream.IntStream;

import static com.smartrecruit.user.controller.CandidateProfileCreateIntegrationTest.FULL_PROFILE;
import static com.smartrecruit.user.support.GatewayIdentity.as;
import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.contains;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.empty;
import static org.hamcrest.Matchers.hasSize;
import static org.hamcrest.Matchers.nullValue;
import static org.hamcrest.Matchers.startsWith;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** BE-USER-09 (photo, headline, about), 12 (certifications), 14 (soft skills, interests), 15 (visibility). */
@SpringBootTest
@AutoConfigureMockMvc
class CandidateRichProfileIntegrationTest {

    private static final String ME = "/api/v1/users/candidates/me";

    @Autowired
    private MockMvc mockMvc;
    @Autowired
    private InternalIdentityVerifier verifier;
    @Autowired
    private CandidateProfileRepository profiles;
    @Autowired
    private CandidatePhotoRepository photos;

    private final UUID candidateId = UUID.randomUUID();

    @BeforeEach
    void createProfile() throws Exception {
        mockMvc.perform(put(ME).with(as(verifier, candidateId, "CANDIDATE"))
                        .contentType(MediaType.APPLICATION_JSON).content(FULL_PROFILE))
                .andExpect(status().isCreated());
    }

    private ResultActions change(String json) throws Exception {
        return mockMvc.perform(patch(ME).with(as(verifier, candidateId, "CANDIDATE"))
                .contentType(MediaType.APPLICATION_JSON).content(json));
    }

    private ResultActions send(UUID account, byte[] file) throws Exception {
        return mockMvc.perform(multipart(HttpMethod.PUT, ME + "/photo").file(new MockMultipartFile("file", "me", "image/png", file))
                .with(as(verifier, account, "CANDIDATE")));
    }

    private ResultActions photoAs(UUID account, String role) throws Exception {
        return mockMvc.perform(get("/api/v1/users/candidates/{id}/photo", candidateId).with(as(verifier, account, role)));
    }

    private ResultActions recruiterView() throws Exception {
        return mockMvc.perform(get("/api/v1/users/candidates/{id}", candidateId).with(as(verifier, UUID.randomUUID(), "RECRUITER")))
                .andExpect(status().isOk());
    }

    private static byte[] image(String format, int width, int height, int type) throws IOException {
        ByteArrayOutputStream output = new ByteArrayOutputStream();
        assertThat(ImageIO.write(new BufferedImage(width, height, type), format, output)).isTrue();
        return output.toByteArray();
    }

    // ───── BE-USER-09 ─────

    @Test
    void headlineAndAboutAreSavedAndShownToRecruiters() throws Exception {
        change("{\"headline\": \"  Développeuse <b>backend</b> \", \"about\": \"J'aime\\nles API.\"}")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.headline").value("Développeuse backend"));

        recruiterView().andExpect(jsonPath("$.headline").value("Développeuse backend"))
                .andExpect(jsonPath("$.about").value("J'aime\nles API."));

        change("{\"headline\": \"" + "x".repeat(121) + "\", \"about\": \"" + "x".repeat(2001) + "\"}")
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.fieldErrors.headline").exists())
                .andExpect(jsonPath("$.fieldErrors.about").exists());
        change("{\"headline\": null}").andExpect(jsonPath("$.headline").value(nullValue()))
                .andExpect(jsonPath("$.about").value("J'aime\nles API."));
    }

    @Test
    void photoIsResizedStoredAndReadByRecruiters() throws Exception {
        String body = send(candidateId, image("png", 2000, 1000, BufferedImage.TYPE_INT_ARGB)).andExpect(status().isOk())
                .andExpect(jsonPath("$.photoUrl").value(startsWith("/api/v1/users/candidates/" + candidateId + "/photo?v=")))
                .andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8);
        recruiterView().andExpect(jsonPath("$.photoUrl").value((String) JsonPath.read(body, "$.photoUrl")));

        byte[] stored = photoAs(UUID.randomUUID(), "RECRUITER").andExpect(status().isOk())
                .andExpect(content().contentType(MediaType.IMAGE_JPEG))
                .andExpect(header().string("X-Content-Type-Options", "nosniff"))
                .andExpect(header().string("Cache-Control", containsString("private")))
                .andReturn().getResponse().getContentAsByteArray();
        BufferedImage resized = ImageIO.read(new ByteArrayInputStream(stored));
        assertThat(resized.getWidth()).isEqualTo(512);
        assertThat(resized.getHeight()).isEqualTo(256);
        // The transparent PNG lies on white.
        assertThat(resized.getRGB(100, 100) & 0xFFFFFF).isEqualTo(0xFFFFFF);

        // A new photo replaces it, under a new address; a small one is not enlarged.
        send(candidateId, image("jpg", 300, 300, BufferedImage.TYPE_INT_RGB)).andExpect(status().isOk())
                .andExpect(jsonPath("$.photoUrl").value(org.hamcrest.Matchers.not((String) JsonPath.read(body, "$.photoUrl"))));
        stored = photoAs(candidateId, "CANDIDATE").andExpect(status().isOk()).andReturn().getResponse().getContentAsByteArray();
        assertThat(ImageIO.read(new ByteArrayInputStream(stored)).getWidth()).isEqualTo(300);
    }

    @Test
    void onlyJpgAndPngOfTwoMegabytesAreAccepted() throws Exception {
        send(candidateId, image("gif", 10, 10, BufferedImage.TYPE_INT_RGB)).andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.message").value(containsString("JPG ou PNG")));
        send(candidateId, "<svg/>".getBytes(StandardCharsets.UTF_8)).andExpect(status().isBadRequest());
        send(candidateId, new byte[0]).andExpect(status().isBadRequest());
        send(candidateId, new byte[2 * 1024 * 1024 + 1]).andExpect(status().isContentTooLarge());
        byte[] png = image("png", 200, 200, BufferedImage.TYPE_INT_RGB);
        send(candidateId, java.util.Arrays.copyOf(png, 40)).andExpect(status().isBadRequest());
        // Header announcing 60 000 × 60 000 pixels: refused without decoding.
        byte[] bomb = png.clone();
        java.nio.ByteBuffer.wrap(bomb).putInt(16, 60_000).putInt(20, 60_000);
        send(candidateId, bomb).andExpect(status().isBadRequest());
        assertThat(photos.existsById(candidateId)).isFalse();
    }

    @Test
    void photoNeedsAProfileAndIsPrivate() throws Exception {
        byte[] png = image("png", 20, 20, BufferedImage.TYPE_INT_RGB);
        send(UUID.randomUUID(), png).andExpect(status().isNotFound());
        photoAs(candidateId, "CANDIDATE").andExpect(status().isNotFound());
        send(candidateId, png).andExpect(status().isOk());
        photoAs(UUID.randomUUID(), "CANDIDATE").andExpect(status().isForbidden());

        for (int i = 0; i < 2; i++) { // idempotent
            mockMvc.perform(delete(ME + "/photo").with(as(verifier, candidateId, "CANDIDATE"))).andExpect(status().isNoContent());
        }
        photoAs(candidateId, "CANDIDATE").andExpect(status().isNotFound());
        recruiterView().andExpect(jsonPath("$.photoUrl").value(nullValue()));
    }

    @Test
    void deletingTheAccountErasesThePhoto() throws Exception {
        send(candidateId, image("png", 20, 20, BufferedImage.TYPE_INT_RGB)).andExpect(status().isOk());
        mockMvc.perform(delete(ME).param("confirm", "true").with(as(verifier, candidateId, "CANDIDATE")))
                .andExpect(status().isNoContent());
        assertThat(photos.existsById(candidateId)).isFalse();
        photoAs(UUID.randomUUID(), "RECRUITER").andExpect(status().isNotFound());
    }

    // ───── BE-USER-12 ─────

    @Test
    void certificationsAreSavedAndMarkedExpired() throws Exception {
        change("""
                {"certifications": [
                  {"name": " OCP Java ", "issuer": "Oracle", "issuedAt": "2019-05-01", "expiresAt": "2022-05-01",
                   "credentialUrl": "https://verify.example.com/?a=1&reg=2"},
                  {"name": "CKA", "issuer": "CNCF", "issuedAt": "2025-01-10", "expiresAt": "2999-01-10"},
                  {"name": "PSM I", "issuer": "Scrum.org", "issuedAt": "2024-03-02", "credentialUrl": ""}]}
                """).andExpect(status().isOk());

        recruiterView().andExpect(jsonPath("$.certifications", hasSize(3)))
                .andExpect(jsonPath("$.certifications[0].name").value("OCP Java"))
                .andExpect(jsonPath("$.certifications[0].credentialUrl").value("https://verify.example.com/?a=1&reg=2"))
                .andExpect(jsonPath("$.certifications[0].issuedAt").value("2019-05-01"))
                .andExpect(jsonPath("$.certifications[*].expired", contains(true, false, false)))
                .andExpect(jsonPath("$.certifications[2].credentialUrl").value(nullValue()));
    }

    @Test
    void invalidCertificationsAreRefused() throws Exception {
        for (String url : new String[]{"http://example.com", "javascript:alert(1)", "https://", "https://x.com/<b>"}) {
            change("{\"certifications\": [{\"name\": \"A\", \"issuer\": \"B\", \"issuedAt\": \"2024-01-01\", \"credentialUrl\": \"" + url + "\"}]}")
                    .andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.fieldErrors['certifications[0].credentialUrl']").exists());
        }
        change("{\"certifications\": [{\"name\": \" \", \"issuer\": null, \"expiresAt\": \"2024-01-01\"}]}")
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.fieldErrors['certifications[0].name']").exists())
                .andExpect(jsonPath("$.fieldErrors['certifications[0].issuer']").exists())
                .andExpect(jsonPath("$.fieldErrors['certifications[0].issuedAt']").exists());
        change("{\"certifications\": [{\"name\": \"A\", \"issuer\": \"B\", \"issuedAt\": \"2024-01-02\", \"expiresAt\": \"2024-01-01\"}]}")
                .andExpect(status().isBadRequest());
        change("{\"certifications\": [null]}").andExpect(status().isBadRequest());
    }

    // ───── BE-USER-14 ─────

    @Test
    void tenSoftSkillsAndInterestsAtMost() throws Exception {
        change("{\"softSkills\": [\" Écoute \", \"écoute\", \"Rigueur\"], \"interests\": [\"Échecs\"]}").andExpect(status().isOk())
                .andExpect(jsonPath("$.softSkills", contains("Écoute", "Rigueur")));
        recruiterView().andExpect(jsonPath("$.softSkills", contains("Écoute", "Rigueur")))
                .andExpect(jsonPath("$.interests", contains("Échecs")));

        change("{\"softSkills\": " + names(10) + "}").andExpect(status().isOk());
        change("{\"softSkills\": " + names(11) + ", \"interests\": " + names(11) + "}").andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.fieldErrors.softSkills").exists())
                .andExpect(jsonPath("$.fieldErrors.interests").exists());
        change("{\"softSkills\": [\" \"], \"interests\": [\"" + "x".repeat(51) + "\"]}").andExpect(status().isBadRequest());
    }

    private static String names(int count) {
        return IntStream.range(0, count).mapToObj(i -> "\"n" + i + "\"").collect(Collectors.joining(",", "[", "]"));
    }

    // ───── BE-USER-15 ─────

    private ResultActions visibility(UUID account, String json) throws Exception {
        return mockMvc.perform(put(ME + "/visibility").with(as(verifier, account, "CANDIDATE"))
                .contentType(MediaType.APPLICATION_JSON).content(json));
    }

    @Test
    void hiddenFieldsAreNotSentToRecruiters() throws Exception {
        mockMvc.perform(put(ME + "/preferences").with(as(verifier, candidateId, "CANDIDATE"))
                .contentType(MediaType.APPLICATION_JSON).content(CandidatePreferencesIntegrationTest.PREFERENCES)).andExpect(status().isOk());
        recruiterView().andExpect(jsonPath("$.phone").isNotEmpty())
                .andExpect(jsonPath("$.location").isNotEmpty())
                .andExpect(jsonPath("$.preferences.expectedSalary").value(3500));

        visibility(candidateId, "{\"phone\": false, \"location\": false, \"expectedSalary\": false, \"searchable\": false}").andExpect(status().isOk())
                .andExpect(jsonPath("$.phone").isNotEmpty())
                .andExpect(jsonPath("$.preferences.expectedSalary").value(3500))
                .andExpect(jsonPath("$.visibility.phone").value(false));

        recruiterView().andExpect(jsonPath("$.phone").value(nullValue()))
                .andExpect(jsonPath("$.location").value(nullValue()))
                .andExpect(jsonPath("$.preferences.expectedSalary").value(nullValue()))
                .andExpect(jsonPath("$.preferences.availability").value("ACTIVE"))
                .andExpect(jsonPath("$.email").isNotEmpty())
                .andExpect(jsonPath("$.visibility").value(nullValue()));
        // Recommendations still use the real salary, and saving the profile keeps the settings.
        mockMvc.perform(get("/internal/v1/candidates/{id}/preferences", candidateId).with(as(verifier, new UUID(0, 0), "SERVICE")))
                .andExpect(jsonPath("$.expectedSalary").value(3500));
        mockMvc.perform(put(ME).with(as(verifier, candidateId, "CANDIDATE"))
                .contentType(MediaType.APPLICATION_JSON).content(FULL_PROFILE)).andExpect(status().isOk());
        recruiterView().andExpect(jsonPath("$.phone").value(nullValue()));
    }

    @Test
    void everyVisibilitySettingIsRequired() throws Exception {
        visibility(candidateId, "{\"phone\": false}").andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.fieldErrors.location").exists())
                .andExpect(jsonPath("$.fieldErrors.expectedSalary").exists())
                .andExpect(jsonPath("$.fieldErrors.searchable").exists());
        visibility(UUID.randomUUID(), "{\"phone\": true, \"location\": true, \"expectedSalary\": true, \"searchable\": true}").andExpect(status().isNotFound());
    }

    @Test
    void olderProfilesAreEmptyAndVisible() throws Exception {
        UUID legacy = profiles.save(CandidateProfile.builder().id(UUID.randomUUID())
                .firstName("Old").lastName("Row").email("old@example.com").build()).getId();
        mockMvc.perform(get(ME).with(as(verifier, legacy, "CANDIDATE"))).andExpect(status().isOk())
                .andExpect(jsonPath("$.headline").value(nullValue()))
                .andExpect(jsonPath("$.photoUrl").value(nullValue()))
                .andExpect(jsonPath("$.certifications", empty()))
                .andExpect(jsonPath("$.softSkills", empty()))
                .andExpect(jsonPath("$.visibility.phone").value(true))
                .andExpect(jsonPath("$.visibility.expectedSalary").value(true))
                .andExpect(jsonPath("$.visibility.searchable").value(false));
    }
}
