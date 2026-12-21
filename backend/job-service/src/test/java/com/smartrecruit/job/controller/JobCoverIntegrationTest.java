package com.smartrecruit.job.controller;

import com.jayway.jsonpath.JsonPath;
import com.smartrecruit.job.model.Job;
import com.smartrecruit.job.model.JobStatus;
import com.smartrecruit.job.repository.JobCoverRepository;
import com.smartrecruit.job.support.JobApiTest;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.http.HttpMethod;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.web.servlet.ResultActions;

import java.io.ByteArrayOutputStream;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.Arrays;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.matchesPattern;
import static org.hamcrest.Matchers.nullValue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * BE-JOB-23 — cover image of an offer. The size limits are checked on a real server: MockMvc skips the
 * multipart parsing of the servlet container.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class JobCoverIntegrationTest extends JobApiTest {

    private static final int MB = 1024 * 1024;
    private static final byte[] PNG = image(64, 0x89, 'P', 'N', 'G', '\r', '\n', 0x1A, '\n');
    private static final byte[] JPEG = image(64, 0xFF, 0xD8, 0xFF, 0xE0);
    private static final byte[] WEBP = image(64, 'R', 'I', 'F', 'F', 56, 0, 0, 0, 'W', 'E', 'B', 'P');

    private final UUID recruiterId = UUID.randomUUID();
    private final UUID companyId = UUID.randomUUID();
    private final UUID candidateId = UUID.randomUUID();
    private final UUID outsiderId = UUID.randomUUID();

    @Autowired
    private JobCoverRepository covers;

    @LocalServerPort
    private int port;

    private UUID jobId;

    @BeforeEach
    void publishedOffer() {
        covers.deleteAll();
        memberOf(recruiterId, companyId, "Acme");
        memberOf(outsiderId, UUID.randomUUID(), "Globex");
        jobId = saveJob(companyId, "Développeur Java", JobStatus.PUBLISHED).getId();
    }

    private static byte[] image(int size, int... signature) {
        byte[] bytes = new byte[size];
        for (int i = 0; i < signature.length; i++) {
            bytes[i] = (byte) signature[i];
        }
        return bytes;
    }

    private ResultActions upload(UUID account, String role, UUID job, byte[] bytes) throws Exception {
        // The announced type is wrong on purpose: only the content counts.
        return mockMvc.perform(multipart(HttpMethod.PUT, "/api/v1/jobs/" + job + "/cover")
                .file(new MockMultipartFile("file", "cover.bin", "application/octet-stream", bytes)).with(as(account, role)));
    }

    private ResultActions read(UUID account, String role, UUID job) throws Exception {
        return mockMvc.perform(get("/api/v1/jobs/" + job + "/cover").with(as(account, role)));
    }

    private static String coverUrl(ResultActions result) throws Exception {
        return JsonPath.read(result.andReturn().getResponse().getContentAsString(), "$.coverUrl");
    }

    @Test
    void acceptedFormatsAreServedWithTheirRealType() throws Exception {
        String[] types = {"image/png", "image/jpeg", "image/webp"};
        byte[][] images = {PNG, JPEG, WEBP};
        for (int i = 0; i < types.length; i++) {
            upload(recruiterId, "RECRUITER", jobId, images[i]).andExpect(status().isOk())
                    .andExpect(jsonPath("$.id").value(jobId.toString()))
                    .andExpect(jsonPath("$.coverUrl", matchesPattern("/api/v1/jobs/" + jobId + "/cover\\?v=\\d+")));
            read(candidateId, "CANDIDATE", jobId).andExpect(status().isOk())
                    .andExpect(header().string("Content-Type", types[i]))
                    .andExpect(header().string("X-Content-Type-Options", "nosniff"))
                    .andExpect(header().string("Cache-Control", containsString("private")))
                    .andExpect(content().bytes(images[i]));
        }
        assertThat(covers.count()).isEqualTo(1);
    }

    @Test
    void theUrlIsListedAndChangesWithEachUpload() throws Exception {
        String first = coverUrl(upload(recruiterId, "RECRUITER", jobId, PNG));
        String second = coverUrl(upload(recruiterId, "RECRUITER", jobId, PNG));

        assertThat(second).isNotEqualTo(first);
        mockMvc.perform(get("/api/v1/jobs").with(as(candidateId, "CANDIDATE")))
                .andExpect(jsonPath("$.content[0].coverUrl").value(second));
        mockMvc.perform(get("/api/v1/jobs/" + jobId).with(as(candidateId, "CANDIDATE")))
                .andExpect(jsonPath("$.coverUrl").value(second));
    }

    @Test
    void anythingElseThanAnImageGets400() throws Exception {
        byte[] svg = "<svg xmlns=\"http://www.w3.org/2000/svg\"><script>alert(1)</script></svg>".getBytes(StandardCharsets.UTF_8);
        byte[] wave = image(64, 'R', 'I', 'F', 'F', 56, 0, 0, 0, 'W', 'A', 'V', 'E');
        for (byte[] refused : new byte[][]{svg, wave, {'R', 'I', 'F', 'F'}, {}}) {
            upload(recruiterId, "RECRUITER", jobId, refused).andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.message").isNotEmpty());
        }
        mockMvc.perform(multipart(HttpMethod.PUT, "/api/v1/jobs/" + jobId + "/cover").with(as(recruiterId, "RECRUITER")))
                .andExpect(status().isBadRequest());
        assertThat(covers.count()).isZero();
    }

    @Test
    void onlyMembersOfTheCompanyMayChangeTheCover() throws Exception {
        upload(outsiderId, "RECRUITER", jobId, PNG).andExpect(status().isForbidden());
        upload(candidateId, "CANDIDATE", jobId, PNG).andExpect(status().isForbidden());
        upload(recruiterId, "RECRUITER", UUID.randomUUID(), PNG).andExpect(status().isNotFound());
        upload(recruiterId, "RECRUITER", jobId, PNG).andExpect(status().isOk());

        mockMvc.perform(delete("/api/v1/jobs/" + jobId + "/cover").with(as(outsiderId, "RECRUITER")))
                .andExpect(status().isForbidden());
        read(candidateId, "CANDIDATE", jobId).andExpect(status().isOk());
        mockMvc.perform(get("/api/v1/jobs/" + jobId + "/cover")).andExpect(status().isOk()); // visitor, BE-JOB-08
    }

    @Test
    void deletingTheCoverIsIdempotent() throws Exception {
        upload(recruiterId, "RECRUITER", jobId, PNG).andExpect(status().isOk());

        for (int i = 0; i < 2; i++) {
            mockMvc.perform(delete("/api/v1/jobs/" + jobId + "/cover").with(as(recruiterId, "RECRUITER")))
                    .andExpect(status().isNoContent());
        }
        read(candidateId, "CANDIDATE", jobId).andExpect(status().isNotFound());
        mockMvc.perform(get("/api/v1/jobs/" + jobId).with(as(candidateId, "CANDIDATE")))
                .andExpect(jsonPath("$.coverUrl").value(nullValue()));
        assertThat(covers.count()).isZero();
    }

    @Test
    void theCoverFollowsTheVisibilityOfTheOfferAndIsFrozenOnceClosed() throws Exception {
        upload(recruiterId, "RECRUITER", jobId, PNG).andExpect(status().isOk());
        Job job = reload(jobId);
        job.setStatus(JobStatus.CLOSED);
        jobRepository.save(job);

        read(candidateId, "CANDIDATE", jobId).andExpect(status().isNotFound());
        read(outsiderId, "RECRUITER", jobId).andExpect(status().isNotFound());
        read(recruiterId, "RECRUITER", jobId).andExpect(status().isOk());
        read(UUID.randomUUID(), "ADMIN", jobId).andExpect(status().isOk());
        read(candidateId, "CANDIDATE", UUID.randomUUID()).andExpect(status().isNotFound());
        upload(recruiterId, "RECRUITER", jobId, JPEG).andExpect(status().isConflict());
    }

    @Test
    void duplicatingCopiesTheCoverAndDeletingTheDraftLeavesTheOriginal() throws Exception {
        upload(recruiterId, "RECRUITER", jobId, WEBP).andExpect(status().isOk());

        String copy = JsonPath.read(mockMvc.perform(post("/api/v1/jobs/" + jobId + "/duplicate").with(as(recruiterId, "RECRUITER")))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString(), "$.id");
        read(recruiterId, "RECRUITER", UUID.fromString(copy)).andExpect(status().isOk()).andExpect(content().bytes(WEBP));

        mockMvc.perform(delete("/api/v1/jobs/" + copy).with(as(recruiterId, "RECRUITER"))).andExpect(status().isNoContent());
        assertThat(covers.existsById(UUID.fromString(copy))).isFalse();
        read(candidateId, "CANDIDATE", jobId).andExpect(status().isOk());
    }

    @Test
    void twoMegabytesAreTheLimit() throws Exception {
        // 1 MB: the most a bytea column holds on H2; PostgreSQL goes up to 1 GB.
        assertThat(uploadForReal(Arrays.copyOf(PNG, MB)).statusCode()).isEqualTo(200);
        assertThat(covers.findById(jobId).orElseThrow().getContent()).hasSize(MB);

        for (int size : new int[]{2 * MB + 1, 5 * MB}) {
            HttpResponse<String> response = uploadForReal(Arrays.copyOf(PNG, size));
            assertThat(response.statusCode()).isEqualTo(413);
            assertThat(response.body()).contains("2 Mo");
        }
        upload(recruiterId, "RECRUITER", jobId, Arrays.copyOf(PNG, 2 * MB + 1)).andExpect(status().isContentTooLarge());
    }

    private HttpResponse<String> uploadForReal(byte[] bytes) throws Exception {
        ByteArrayOutputStream body = new ByteArrayOutputStream();
        body.write(("--limite\r\nContent-Disposition: form-data; name=\"file\"; filename=\"cover.png\"\r\n"
                + "Content-Type: image/png\r\n\r\n").getBytes(StandardCharsets.UTF_8));
        body.write(bytes);
        body.write("\r\n--limite--\r\n".getBytes(StandardCharsets.UTF_8));
        long now = Instant.now().getEpochSecond();
        try (HttpClient client = HttpClient.newBuilder().version(HttpClient.Version.HTTP_1_1).build()) {
            return client.send(HttpRequest.newBuilder(URI.create("http://localhost:" + port + "/api/v1/jobs/" + jobId + "/cover"))
                    .header("Content-Type", "multipart/form-data; boundary=limite")
                    .header("X-Auth-User-Id", recruiterId.toString()).header("X-Auth-User-Role", "RECRUITER")
                    .header("X-Auth-Timestamp", Long.toString(now))
                    .header("X-Auth-Signature", verifier.sign(recruiterId.toString(), "RECRUITER", now))
                    .PUT(HttpRequest.BodyPublishers.ofByteArray(body.toByteArray())).build(), HttpResponse.BodyHandlers.ofString());
        }
    }
}
