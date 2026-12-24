package com.smartrecruit.application.webhook;

import com.jayway.jsonpath.JsonPath;
import com.smartrecruit.application.calendar.TokenCipher;
import com.smartrecruit.application.client.CompanyDirectoryClient;
import com.smartrecruit.application.model.Application;
import com.smartrecruit.application.model.ApplicationStatus;
import com.smartrecruit.application.support.ApiTestSupport;
import com.smartrecruit.application.support.FakeServices;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.test.web.servlet.ResultActions;
import tools.jackson.databind.ObjectMapper;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.hamcrest.Matchers.nullValue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** BE-API-02: webhook of a company, reserved to its owners, and the sending of its queue. */
class WebhookIntegrationTest extends ApiTestSupport {

    private static final String PATH = "/api/v1/webhooks/me";
    private static final String URL = "https://93.184.216.34/hook";

    @Autowired
    private WebhookRepository webhooks;
    @Autowired
    private WebhookDeliveryRepository deliveries;
    @Autowired
    private WebhookService service;
    @Autowired
    private WebhookTargets targets;
    @Autowired
    private CompanyDirectoryClient companies;
    @Autowired
    private TokenCipher cipher;
    @Autowired
    private ObjectMapper json;

    private final UUID owner = UUID.randomUUID();
    private final UUID company = UUID.randomUUID();
    private final UUID otherOwner = UUID.randomUUID();
    private final UUID otherCompany = UUID.randomUUID();
    private final WebhookSender sender = mock(WebhookSender.class);
    private final Instant now = Instant.now().truncatedTo(ChronoUnit.SECONDS);

    @BeforeEach
    void companies() {
        webhooks.deleteAll();
        deliveries.deleteAll();
        stubMembership(owner, company, "OWNER");
        stubMembership(otherOwner, otherCompany, "OWNER");
        FakeServices.on("POST /internal/v1/audit-events", 201, "");
    }

    private ResultActions set(UUID caller, String url) throws Exception {
        return call(put(PATH), caller, "RECRUITER", "{\"url\":\"%s\"}".formatted(url));
    }

    private WebhookService at(Instant instant) {
        return new WebhookService(webhooks, deliveries, targets, sender, companies, cipher, json, Clock.fixed(instant, ZoneOffset.UTC));
    }

    private Webhook hook(UUID companyId) {
        return webhooks.save(Webhook.builder().companyId(companyId).url(URL).secret(cipher.encrypt("whsec_1")).createdAt(now).build());
    }

    private WebhookDelivery due(UUID companyId, Instant createdAt) {
        return deliveries.save(WebhookDelivery.builder().id(UUID.randomUUID()).companyId(companyId).event("application.received")
                .payload("{}").status("PENDING").createdAt(createdAt).nextAttemptAt(createdAt).build());
    }

    private void answers(boolean ok, String detail) {
        when(sender.send(anyString(), anyString(), anyString(), anyString())).thenReturn(new WebhookSender.Result(ok, detail));
    }

    private Application application(UUID companyId) {
        return Application.builder().id(UUID.randomUUID()).jobId(UUID.randomUUID()).candidateId(UUID.randomUUID())
                .companyId(companyId).status(ApplicationStatus.RECEIVED).appliedAt(now).build();
    }

    @Test
    void theSecretIsOnlyShownOnceAndStoredEncrypted() throws Exception {
        call(get(PATH), owner, "RECRUITER", null).andExpect(status().isNotFound());

        String body = set(owner, " " + URL + " ").andExpect(status().isOk()).andExpect(jsonPath("$.url").value(URL))
                .andReturn().getResponse().getContentAsString();
        String secret = JsonPath.read(body, "$.secret");

        assertThat(secret).matches("whsec_[0-9a-f]{64}");
        assertThat(webhooks.findById(company).orElseThrow().getSecret()).doesNotContain(secret);
        call(get(PATH), owner, "RECRUITER", null).andExpect(status().isOk())
                .andExpect(jsonPath("$.url").value(URL)).andExpect(jsonPath("$.secret").value(nullValue()));
    }

    @Test
    void everyNewAddressHasANewSecret() throws Exception {
        String first = JsonPath.read(set(owner, URL).andReturn().getResponse().getContentAsString(), "$.secret");
        String second = JsonPath.read(set(owner, URL + "/2").andReturn().getResponse().getContentAsString(), "$.secret");

        assertThat(second).isNotEqualTo(first);
        assertThat(webhooks.count()).isEqualTo(1);
    }

    @Test
    void theQueryOfTheAddressIsKeptAsTyped() throws Exception {
        set(owner, URL + "?key=1&region=eu&copy=2").andExpect(jsonPath("$.url").value(URL + "?key=1&region=eu&copy=2"));
    }

    @Test
    void anInternalOrMissingAddressIsRefused() throws Exception {
        for (String url : new String[]{"http://93.184.216.34/", "https://169.254.169.254/latest", "https://localhost/", "", "nope"}) {
            set(owner, url).andExpect(status().isBadRequest());
        }
        call(put(PATH), owner, "RECRUITER", "{}").andExpect(status().isBadRequest());
        assertThat(webhooks.count()).isZero();
    }

    @Test
    void onlyAnOwnerOfACompanyManagesTheWebhook() throws Exception {
        hook(company);
        UUID member = UUID.randomUUID();
        stubMembership(member, company, "MEMBER");
        UUID withoutCompany = UUID.randomUUID();

        for (UUID caller : new UUID[]{member, withoutCompany}) {
            call(get(PATH), caller, "RECRUITER", null).andExpect(status().isForbidden());
            set(caller, URL + "/mine").andExpect(status().isForbidden());
            call(delete(PATH), caller, "RECRUITER", null).andExpect(status().isForbidden());
            call(get(PATH + "/deliveries"), caller, "RECRUITER", null).andExpect(status().isForbidden());
        }
        call(get(PATH), owner, "CANDIDATE", null).andExpect(status().isForbidden());
        mockMvc.perform(get(PATH)).andExpect(status().isUnauthorized());
        assertThat(webhooks.findById(company).orElseThrow().getUrl()).isEqualTo(URL);
    }

    @Test
    void anotherCompanyNeitherSeesNorTouchesTheWebhook() throws Exception {
        hook(company);
        due(company, now);

        call(get(PATH), otherOwner, "RECRUITER", null).andExpect(status().isNotFound());
        call(get(PATH + "/deliveries"), otherOwner, "RECRUITER", null).andExpect(jsonPath("$.length()").value(0));
        set(otherOwner, URL + "/other").andExpect(status().isOk());
        call(delete(PATH), otherOwner, "RECRUITER", null).andExpect(status().isNoContent());

        assertThat(webhooks.findAll()).singleElement().satisfies(hook -> assertThat(hook.getUrl()).isEqualTo(URL));
        assertThat(deliveries.count()).isEqualTo(1);
    }

    @Test
    void removingDeletesTheHistoryAndCanBeRepeated() throws Exception {
        hook(company);
        due(company, now);

        call(delete(PATH), owner, "RECRUITER", null).andExpect(status().isNoContent());
        call(delete(PATH), owner, "RECRUITER", null).andExpect(status().isNoContent());

        assertThat(webhooks.count()).isZero();
        assertThat(deliveries.count()).isZero();
    }

    @Test
    void applyingAndChangingTheStatusQueueEventsWithoutPersonalData() throws Exception {
        hook(company);
        UUID candidate = UUID.randomUUID();
        UUID job = UUID.randomUUID();
        stubJob(job, company, "PUBLISHED", now);
        stubReadiness(candidate, true, true, null);

        String body = call(post("/api/v1/applications"), candidate, "CANDIDATE", "{\"jobId\":\"%s\"}".formatted(job))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString();
        String id = JsonPath.read(body, "$.id");
        call(patch("/api/v1/applications/" + id + "/status"), owner, "RECRUITER", "{\"status\":\"IN_REVIEW\"}")
                .andExpect(status().isOk());

        call(get(PATH + "/deliveries"), owner, "RECRUITER", null).andExpect(jsonPath("$.length()").value(2))
                .andExpect(jsonPath("$[0].event").value("application.status_changed"))
                .andExpect(jsonPath("$[1].event").value("application.received"))
                .andExpect(jsonPath("$[1].status").value("PENDING"));
        String payload = deliveries.findTop20ByCompanyIdOrderByCreatedAtDesc(company).getFirst().getPayload();
        assertThat(JsonPath.<String>read(payload, "$.data.applicationId")).isEqualTo(id);
        assertThat(JsonPath.<String>read(payload, "$.data.jobId")).isEqualTo(job.toString());
        assertThat(JsonPath.<String>read(payload, "$.data.status")).isEqualTo("IN_REVIEW");
        assertThat(payload).doesNotContain(candidate.toString());
    }

    @Test
    void nothingIsQueuedWithoutAWebhook() {
        hook(company);
        service.emit("application.received", application(otherCompany));
        service.emit("application.received", application(null));
        assertThat(deliveries.count()).isZero();
    }

    @Test
    void aFailingQueueNeverFailsTheApplication() {
        WebhookRepository broken = mock(WebhookRepository.class);
        doThrow(new IllegalStateException("base indisponible")).when(broken).existsById(any());
        WebhookService failing = new WebhookService(broken, deliveries, targets, sender, companies, cipher, json, Clock.systemUTC());

        assertThatCode(() -> failing.emit("application.received", application(company))).doesNotThrowAnyException();
    }

    @Test
    void aDeliveredEventIsNotSentAgain() {
        hook(company);
        UUID id = due(company, now).getId();
        answers(true, "HTTP 200");

        at(now).sendDue();
        at(now.plus(Duration.ofDays(1))).sendDue();

        verify(sender).send(URL, "whsec_1", "application.received", "{}");
        WebhookDelivery sent = deliveries.findById(id).orElseThrow();
        assertThat(sent.getStatus()).isEqualTo("DELIVERED");
        assertThat(sent.getAttempts()).isEqualTo(1);
        assertThat(sent.getNextAttemptAt()).isNull();
    }

    @Test
    void aFailedEventIsRetriedThreeTimesThenGivenUp() {
        hook(company);
        UUID id = due(company, now).getId();
        answers(false, "x".repeat(300));
        Instant time = now;

        for (Duration delay : WebhookService.RETRIES) {
            at(time).sendDue();
            WebhookDelivery waiting = deliveries.findById(id).orElseThrow();
            assertThat(waiting.getStatus()).isEqualTo("PENDING");
            assertThat(waiting.getNextAttemptAt()).isEqualTo(time.plus(delay));
            at(time.plus(delay).minusSeconds(1)).sendDue();
            assertThat(deliveries.findById(id).orElseThrow().getAttempts()).isEqualTo(waiting.getAttempts());
            time = time.plus(delay);
        }
        at(time).sendDue();

        WebhookDelivery failed = deliveries.findById(id).orElseThrow();
        assertThat(failed.getStatus()).isEqualTo("FAILED");
        assertThat(failed.getAttempts()).isEqualTo(4);
        assertThat(failed.getNextAttemptAt()).isNull();
        assertThat(failed.getLastResult()).hasSize(200);
    }

    @Test
    void anUnreadableSecretFailsWithoutBlockingTheOtherCompanies() {
        Webhook unreadable = hook(company);
        unreadable.setSecret("altéré");
        webhooks.save(unreadable);
        UUID first = due(company, now.minusSeconds(2)).getId();
        hook(otherCompany);
        UUID second = due(otherCompany, now.minusSeconds(1)).getId();
        answers(true, "HTTP 200");

        at(now).sendDue();

        assertThat(deliveries.findById(first).orElseThrow().getLastResult()).contains("Secret illisible");
        assertThat(deliveries.findById(second).orElseThrow().getStatus()).isEqualTo("DELIVERED");
    }

    @Test
    void anAddressStoredBeforeTheChecksIsRefusedAndDoesNotStopTheQueue() {
        for (String url : new String[]{"https://93.184.216.34:99999/", "https://127.0.0.1/"}) {
            Webhook hook = hook(company);
            hook.setUrl(url);
            webhooks.save(hook);
            UUID id = due(company, now).getId();

            service.sendDue();

            WebhookDelivery refused = deliveries.findById(id).orElseThrow();
            assertThat(refused.getLastResult()).isEqualTo("Adresse refusée ou introuvable");
            assertThat(refused.getAttempts()).isEqualTo(1);
        }
    }

    @Test
    void theEventsOfARemovedWebhookAreDropped() {
        due(company, now);
        at(now).sendDue();
        assertThat(deliveries.count()).isZero();
        verify(sender, never()).send(any(), any(), any(), any());
    }

    @Test
    void theHistoryIsKeptThirtyDays() {
        due(company, now.minus(Duration.ofDays(31)));
        UUID recent = due(company, now.minus(Duration.ofDays(29))).getId();

        new WebhookScheduler(service).purge();

        assertThat(deliveries.findAll()).extracting(WebhookDelivery::getId).containsExactly(recent);
    }
}
