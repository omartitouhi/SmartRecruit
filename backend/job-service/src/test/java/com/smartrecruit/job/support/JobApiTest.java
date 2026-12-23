package com.smartrecruit.job.support;

import com.smartrecruit.job.model.ContractType;
import com.smartrecruit.job.model.ExperienceLevel;
import com.smartrecruit.job.model.Job;
import com.smartrecruit.job.model.JobSkill;
import com.smartrecruit.job.model.JobStatus;
import com.smartrecruit.job.repository.JobRepository;
import com.smartrecruit.job.security.InternalIdentityVerifier;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.scheduling.concurrent.ThreadPoolTaskExecutor;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.RequestPostProcessor;
import org.springframework.transaction.support.TransactionTemplate;

import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

import static org.awaitility.Awaitility.await;

/**
 * Base of the job API integration tests: MockMvc over the real application on H2, with the other
 * services replaced by {@link FakeBackends}. Requests carry the identity the api-gateway would sign.
 */
@SpringBootTest
@AutoConfigureMockMvc
public abstract class JobApiTest {

    protected static final FakeBackends BACKENDS = FakeBackends.INSTANCE;

    @DynamicPropertySource
    static void pointToFakeBackends(DynamicPropertyRegistry registry) {
        registry.add("services.ai-service-uri", BACKENDS::uri);
        registry.add("services.user-service-uri", BACKENDS::uri);
        registry.add("services.application-service-uri", BACKENDS::uri);
    }

    @Autowired
    protected MockMvc mockMvc;

    @Autowired
    protected InternalIdentityVerifier verifier;

    @Autowired
    protected JobRepository jobRepository;

    @Autowired
    private TransactionTemplate transaction;

    @Autowired
    private ThreadPoolTaskExecutor backgroundTasks;

    /** Analyses and notifications run in the background: a late one must not reach the next test. */
    @AfterEach
    protected void finishBackgroundTasks() {
        await().atMost(Duration.ofSeconds(20))
                .until(() -> backgroundTasks.getActiveCount() == 0 && backgroundTasks.getQueueSize() == 0);
    }

    @BeforeEach
    void resetBackendsAndData() {
        BACKENDS.reset();
        jobRepository.deleteAll();
    }

    protected RequestPostProcessor as(UUID accountId, String role) {
        return request -> {
            long now = Instant.now().getEpochSecond();
            request.addHeader(InternalIdentityVerifier.USER_ID, accountId.toString());
            request.addHeader(InternalIdentityVerifier.USER_ROLE, role);
            request.addHeader(InternalIdentityVerifier.TIMESTAMP, Long.toString(now));
            request.addHeader(InternalIdentityVerifier.SIGNATURE, verifier.sign(accountId.toString(), role, now));
            return request;
        };
    }

    /** Identity forwarded by the gateway with the {@code emailVerified} flag (BE-AUTH-08), signed or forged. */
    protected RequestPostProcessor as(UUID accountId, String role, boolean emailVerified, boolean validSignature) {
        return request -> {
            as(accountId, role).postProcessRequest(request);
            long now = Long.parseLong(request.getHeader(InternalIdentityVerifier.TIMESTAMP));
            request.addHeader(InternalIdentityVerifier.EMAIL_VERIFIED, Boolean.toString(emailVerified));
            request.addHeader(InternalIdentityVerifier.EMAIL_VERIFIED_SIGNATURE, validSignature
                    ? verifier.signEmailVerified(accountId.toString(), role, now, emailVerified) : "forged");
            return request;
        };
    }

    /** user-service knows {@code accountId} as a member of {@code companyId}. */
    protected void memberOf(UUID accountId, UUID companyId, String companyName) {
        BACKENDS.respond("/internal/v1/companies/by-member/" + accountId, 200,
                "{\"id\": \"%s\", \"name\": \"%s\", \"logoUrl\": null}".formatted(companyId, companyName));
    }

    /** Same, for a company without the free plan's limit on published offers (BE-SUB-01). */
    protected void memberOfPremium(UUID accountId, UUID companyId, String companyName) {
        BACKENDS.respond("/internal/v1/companies/by-member/" + accountId, 200,
                "{\"id\": \"%s\", \"name\": \"%s\", \"logoUrl\": null, \"plan\": \"PREMIUM\"}".formatted(companyId, companyName));
    }

    /** user-service directory answering the batch lookup used for {@code companyName}. */
    protected void directoryKnows(UUID companyId, String companyName) {
        BACKENDS.respond("/internal/v1/companies", 200,
                "[{\"id\": \"%s\", \"name\": \"%s\", \"logoUrl\": null}]".formatted(companyId, companyName));
    }

    /** Reads a job back with its skills loaded, as the lazy collection needs a session. */
    protected Job reload(UUID jobId) {
        return transaction.execute(status -> {
            Job job = jobRepository.findById(jobId).orElseThrow();
            job.getRequiredSkills().size();
            return job;
        });
    }

    protected static List<String> skillNames(Job job) {
        return job.getRequiredSkills().stream().map(JobSkill::getName).toList();
    }

    protected Job saveJob(UUID companyId, String title, JobStatus status) {
        Instant now = Instant.parse("2026-10-01T09:00:00Z");
        return jobRepository.save(Job.builder()
                .id(UUID.randomUUID()).companyId(companyId).title(title)
                .description("Une description suffisamment longue pour le poste")
                .requiredSkills(new ArrayList<>(List.of(JobSkill.of("Java"), JobSkill.of("Spring"))))
                .experienceLevel(ExperienceLevel.SENIOR).contractType(ContractType.CDI)
                .location("Tunis").status(status)
                .publishedAt(status == JobStatus.DRAFT ? null : now).updatedAt(now)
                .build());
    }
}
