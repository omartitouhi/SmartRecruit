package com.smartrecruit.application.controller;

import com.smartrecruit.application.mail.EmailSender;
import com.smartrecruit.application.model.Application;
import com.smartrecruit.application.model.ApplicationSource;
import com.smartrecruit.application.model.Referral;
import com.smartrecruit.application.repository.ReferralRepository;
import com.smartrecruit.application.support.ApiTestSupport;
import com.smartrecruit.application.support.FakeServices;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.ResultActions;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** BE-APP-10: referrals, and the link with the application made afterwards. */
class ReferralIntegrationTest extends ApiTestSupport {

    private static final String REFERRALS = "/api/v1/applications/referrals";

    @Autowired
    private ReferralRepository referrals;
    @MockitoBean
    private EmailSender emailSender;

    private final UUID recruiter = UUID.randomUUID();
    private final UUID stranger = UUID.randomUUID();
    private final UUID company = UUID.randomUUID();
    private final UUID candidate = UUID.randomUUID();
    private final UUID job = UUID.randomUUID();

    @BeforeEach
    void stubs() {
        referrals.deleteAll();
        stubCompanyOf(recruiter, company);
        stubCompanyOf(stranger, UUID.randomUUID());
        stubJob(job, company, "PUBLISHED", Instant.now());
        stubReadiness(candidate, true, true, null);
    }

    private ResultActions refer(UUID caller, UUID jobId, String email, String message) throws Exception {
        return call(post(REFERRALS), caller, "RECRUITER",
                "{\"jobId\":\"%s\",\"email\":\"%s\",\"message\":\"%s\"}".formatted(jobId, email, message));
    }

    private Application apply() throws Exception {
        call(post("/api/v1/applications"), candidate, "CANDIDATE", "{\"jobId\":\"%s\"}".formatted(job)).andExpect(status().isCreated());
        return applications.findAll().getFirst();
    }

    @Test
    void thePersonReceivesAnInvitationWithTheMessageAndTheOffer() throws Exception {
        refer(recruiter, job, "Lina@Example.com", "Un poste pour toi").andExpect(status().isCreated())
                .andExpect(jsonPath("$.email").value("lina@example.com"))
                .andExpect(jsonPath("$.referrerId").value(recruiter.toString()));

        verify(emailSender).send(eq("lina@example.com"), eq("Une offre vous est recommandée : Dev Java"),
                argThat(body -> body.contains("Son message :\nUn poste pour toi") && body.contains("http://frontend.test/jobs/" + job)));
    }

    @Test
    void aBlankMessageIsLeftOut() throws Exception {
        refer(recruiter, job, "lina@example.com", " ").andExpect(status().isCreated());
        verify(emailSender).send(any(), any(), argThat(body -> !body.contains("Son message")));
    }

    @Test
    void aPersonIsReferredOncePerOffer() throws Exception {
        refer(recruiter, job, "lina@example.com", "").andExpect(status().isCreated());
        refer(recruiter, job, "LINA@example.com", "").andExpect(status().isConflict());

        UUID otherJob = UUID.randomUUID();
        stubJob(otherJob, company, "PUBLISHED", Instant.now());
        refer(recruiter, otherJob, "lina@example.com", "").andExpect(status().isCreated());
    }

    @Test
    void refusesAnotherCompanyAnUnknownOrClosedOfferAndABadEmail() throws Exception {
        refer(stranger, job, "lina@example.com", "").andExpect(status().isForbidden());
        refer(UUID.randomUUID(), job, "lina@example.com", "").andExpect(status().isForbidden());
        refer(recruiter, UUID.randomUUID(), "lina@example.com", "").andExpect(status().isNotFound());
        refer(recruiter, job, "pas-un-email", "").andExpect(status().isBadRequest());
        stubJob(job, company, "CLOSED", Instant.now());
        refer(recruiter, job, "lina@example.com", "").andExpect(status().isConflict());

        assertThat(referrals.count()).isZero();
        verify(emailSender, never()).send(any(), any(), any());
    }

    @Test
    void onlyTheCompanyOfTheOfferListsItsReferrals() throws Exception {
        refer(recruiter, job, "lina@example.com", "");

        call(get(REFERRALS).param("jobId", job.toString()), recruiter, "RECRUITER", null).andExpect(status().isOk())
                .andExpect(jsonPath("$[0].email").value("lina@example.com"));
        call(get(REFERRALS).param("jobId", job.toString()), stranger, "RECRUITER", null).andExpect(status().isForbidden());
        call(get(REFERRALS).param("jobId", job.toString()), candidate, "CANDIDATE", null).andExpect(status().isForbidden());
    }

    @Test
    void anApplicationWithTheReferredEmailIsMarkedAndForgottenWithTheCandidate() throws Exception {
        refer(recruiter, job, "lina@example.com", "");
        stubAccount(candidate, "Lina@example.com", "ACTIVE");

        Application application = apply();

        assertThat(application.getReferredBy()).isEqualTo(recruiter);
        assertThat(application.getSource()).isEqualTo(ApplicationSource.REFERRAL);
        assertThat(referrals.findAll()).extracting(Referral::getApplicationId).containsExactly(application.getId());

        call(delete("/internal/v1/candidates/" + candidate + "/data"), new UUID(0, 0), "SERVICE", null)
                .andExpect(status().isNoContent());
        assertThat(referrals.count()).isZero();
    }

    /** BE-DASH-06: a page cannot claim a referral. */
    @Test
    void theSourceIsRecordedExceptAClaimedReferral() throws Exception {
        assertThat(apply().getSource()).isEqualTo(ApplicationSource.PLATFORM);
        for (ApplicationSource claimed : List.of(ApplicationSource.WIDGET, ApplicationSource.REFERRAL)) {
            applications.deleteAll();
            call(post("/api/v1/applications"), candidate, "CANDIDATE", "{\"jobId\":\"%s\",\"source\":\"%s\"}".formatted(job, claimed))
                    .andExpect(status().isCreated());
            assertThat(applications.findAll().getFirst().getSource())
                    .isEqualTo(claimed == ApplicationSource.WIDGET ? claimed : ApplicationSource.PLATFORM);
        }
    }

    @Test
    void anotherEmailAnInactiveAccountOrAFailingAuthServiceLeavesTheApplicationUnmarked() throws Exception {
        refer(recruiter, job, "lina@example.com", "");
        for (Runnable stub : List.<Runnable>of(() -> stubAccount(candidate, "autre@example.com", "ACTIVE"),
                () -> stubAccount(candidate, "lina@example.com", "SUSPENDED"),
                () -> FakeServices.on("GET /internal/v1/accounts/" + candidate, 500, ""))) {
            stub.run();
            assertThat(apply().getReferredBy()).isNull();
            applications.deleteAll();
        }
    }
}
