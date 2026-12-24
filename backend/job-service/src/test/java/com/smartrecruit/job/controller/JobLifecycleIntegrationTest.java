package com.smartrecruit.job.controller;

import com.smartrecruit.job.config.JobExpiryScheduler;
import com.smartrecruit.job.model.ContractType;
import com.smartrecruit.job.model.Job;
import com.smartrecruit.job.model.JobSkill;
import com.smartrecruit.job.model.JobStatus;
import com.smartrecruit.job.service.JobExpiryService;
import com.smartrecruit.job.service.JobModerationService;
import com.smartrecruit.job.service.JobService;
import com.smartrecruit.job.support.JobApiTest;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.dao.DataAccessResourceFailureException;
import org.springframework.test.web.servlet.ResultActions;

import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.stream.Collectors;
import java.util.stream.IntStream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.hamcrest.Matchers.contains;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** Closing and warning at the deadline (EXT-JOB-01, BE-JOB-14), job market figures (BE-DASH-05) and usage of a site (BE-COMP-13). */
class JobLifecycleIntegrationTest extends JobApiTest {

    private static final String NOTIFICATIONS = "/internal/v1/notifications";

    @Autowired
    private JobExpiryService expiry;
    @Autowired
    private JobService jobService;
    @Autowired
    private JobModerationService moderation;

    private final UUID companyId = UUID.randomUUID();
    private final UUID contact = UUID.randomUUID();
    private final LocalDate today = LocalDate.now(ZoneOffset.UTC);

    private Job closingOn(LocalDate deadline, JobStatus status, UUID contactId) {
        Job job = saveJob(companyId, "Développeur Java", status);
        job.setApplicationDeadline(deadline);
        job.setContactRecruiterId(contactId);
        return jobRepository.save(job);
    }

    @Test
    void offersCloseTheDayAfterTheirDeadline() {
        Job over = closingOn(today.minusDays(1), JobStatus.PUBLISHED, null);
        Job lastDay = closingOn(today, JobStatus.PUBLISHED, null);
        Job draft = closingOn(today.minusDays(1), JobStatus.DRAFT, null);

        assertThat(expiry.closeExpiredOffers()).isEqualTo(1);
        assertThat(expiry.closeExpiredOffers()).isZero();

        assertThat(reload(over.getId()).getStatus()).isEqualTo(JobStatus.CLOSED);
        assertThat(reload(lastDay.getId()).getStatus()).isEqualTo(JobStatus.PUBLISHED);
        assertThat(reload(draft.getId()).getStatus()).isEqualTo(JobStatus.DRAFT);
    }

    @Test
    void theContactIsToldOnceThatTheOfferWasModerated() {
        BACKENDS.respond(NOTIFICATIONS, 200, "");
        Job job = closingOn(today.plusDays(9), JobStatus.PUBLISHED, contact);

        moderation.moderate(job.getId(), "Contenu trompeur");
        assertThat(BACKENDS.awaitCallsTo(NOTIFICATIONS, 1).getFirst().body())
                .contains(contact.toString(), "JOB_MODERATED", "Développeur Java", "/recruiter/jobs");

        moderation.moderate(job.getId(), "Autre motif");
        assertThat(BACKENDS.awaitCallsTo(NOTIFICATIONS, 1)).hasSize(1);
    }

    @Test
    void theContactIsWarnedOncePerDeadline() {
        BACKENDS.respond(NOTIFICATIONS, 200, "");
        Job job = closingOn(today.plusDays(3), JobStatus.PUBLISHED, contact);
        closingOn(today.plusDays(4), JobStatus.PUBLISHED, contact);
        closingOn(today.plusDays(1), JobStatus.CLOSED, contact);
        Instant updated = reload(job.getId()).getUpdatedAt();

        assertThat(expiry.warnBeforeExpiry()).isEqualTo(1);
        assertThat(expiry.warnBeforeExpiry()).isZero();
        assertThat(BACKENDS.awaitCallsTo(NOTIFICATIONS, 1).getFirst().body()).contains(contact.toString(), "JOB_EXPIRING",
                today.plusDays(3).format(DateTimeFormatter.ofPattern("dd/MM/yyyy")), "/recruiter/jobs/" + job.getId() + "/edit");
        assertThat(reload(job.getId()).getUpdatedAt()).isEqualTo(updated);

        Job moved = jobRepository.findById(job.getId()).orElseThrow();
        moved.setApplicationDeadline(today.plusDays(2));
        jobRepository.save(moved);
        assertThat(expiry.warnBeforeExpiry()).isEqualTo(1);
    }

    @Test
    void withoutContactTheWholeCompanyIsWarnedByBatchesOf500() {
        List<String> members = IntStream.range(0, 501).mapToObj(i -> UUID.randomUUID().toString()).toList();
        BACKENDS.respond("/internal/v1/companies/" + companyId + "/members", 200,
                members.stream().collect(Collectors.joining("\",\"", "[\"", "\"]")));
        closingOn(today, JobStatus.PUBLISHED, null);

        // The fake backend answers 404 to the first batch: the second one is sent all the same.
        assertThat(expiry.warnBeforeExpiry()).isZero();
        String sent = BACKENDS.awaitCallsTo(NOTIFICATIONS, 2).stream().map(call -> call.body()).collect(Collectors.joining());
        assertThat(members).allSatisfy(member -> assertThat(sent).contains(member));
    }

    @Test
    void aWarningThatCouldNotBeSentIsTriedAgainByTheNextRun() {
        String members = "/internal/v1/companies/" + companyId + "/members";
        Job job = closingOn(today.plusDays(1), JobStatus.PUBLISHED, null);

        BACKENDS.respond(members, 503, "");
        assertThat(expiry.warnBeforeExpiry()).isZero();
        assertThat(BACKENDS.callsTo(NOTIFICATIONS)).isEmpty();
        BACKENDS.respond(members, 200, "[\"" + contact + "\"]");
        BACKENDS.respond(NOTIFICATIONS, 503, "");
        assertThat(expiry.warnBeforeExpiry()).isZero();
        assertThat(reload(job.getId()).getExpiryWarnedFor()).isNull();

        BACKENDS.respond(NOTIFICATIONS, 200, "");
        assertThat(expiry.warnBeforeExpiry()).isEqualTo(1);
        assertThat(expiry.warnBeforeExpiry()).isZero();
        assertThat(BACKENDS.callsTo(NOTIFICATIONS)).hasSize(2);
    }

    @Test
    void oneRunClosesPublishesAndWarnsAndSurvivesADatabaseFailure() {
        Job over = closingOn(today.minusDays(1), JobStatus.PUBLISHED, null);
        Job due = saveJob(companyId, "Programmée", JobStatus.DRAFT);
        due.setPublishAt(Instant.now().minusSeconds(60));
        due.setApplicationDeadline(today.plusDays(1));
        due.setContactRecruiterId(contact);
        jobRepository.save(due);
        directoryKnows(companyId, "Acme");
        BACKENDS.respond(NOTIFICATIONS, 200, "");

        new JobExpiryScheduler(expiry, jobService).closeExpiredOffers();
        assertThat(reload(over.getId()).getStatus()).isEqualTo(JobStatus.CLOSED);
        assertThat(reload(due.getId()).getStatus()).isEqualTo(JobStatus.PUBLISHED);
        assertThat(reload(due.getId()).getExpiryWarnedFor()).isEqualTo(today.plusDays(1));

        JobExpiryService broken = mock(JobExpiryService.class);
        when(broken.closeExpiredOffers()).thenThrow(new DataAccessResourceFailureException("base arrêtée"));
        assertThatCode(() -> new JobExpiryScheduler(broken, jobService).closeExpiredOffers()).doesNotThrowAnyException();
        verify(broken).warnBeforeExpiry();
    }

    // --- figures for the other services

    private ResultActions asService(String path) throws Exception {
        return mockMvc.perform(get(path).with(as(UUID.randomUUID(), "SERVICE"))).andExpect(status().isOk());
    }

    private void onTheMarket(String location, ContractType contract, JobStatus status, int daysAgo, String... skills) {
        Job job = saveJob(companyId, "Offre", status);
        job.setLocation(location);
        job.setContractType(contract);
        job.setPublishedAt(Instant.now().minus(daysAgo, ChronoUnit.DAYS));
        job.setRequiredSkills(new ArrayList<>(List.of(skills).stream().map(JobSkill::of).toList()));
        jobRepository.save(job);
    }

    @Test
    void theMarketCountsTheOffersOfTheLastNinetyDays() throws Exception {
        onTheMarket("Tunis, Lac 2", ContractType.CDI, JobStatus.PUBLISHED, 1, "Java", "java ", "SQL");
        onTheMarket("tunis (centre)", ContractType.CDI, JobStatus.CLOSED, 80, "JAVA");
        onTheMarket("Sfax", ContractType.STAGE, JobStatus.PUBLISHED, 2, "SQL", "Python", "Java");
        onTheMarket(null, null, JobStatus.PUBLISHED, 2, "Cobol");
        onTheMarket("Tunis", ContractType.CDD, JobStatus.PUBLISHED, 91, "Fortran");
        onTheMarket("Tunis", ContractType.CDD, JobStatus.MODERATED, 1, "Fortran");

        asService("/internal/v1/jobs/market").andExpect(jsonPath("$.offers").value(4))
                .andExpect(jsonPath("$.skills[*].offers", contains(3, 2, 1, 1)))
                .andExpect(jsonPath("$.skills[2].name").value("Cobol"))
                .andExpect(jsonPath("$.contracts[*].name", contains("CDI", "STAGE")))
                .andExpect(jsonPath("$.cities[*].offers", contains(2, 1)));
        asService("/internal/v1/jobs/market?location= TUNIS ").andExpect(jsonPath("$.offers").value(2))
                .andExpect(jsonPath("$.skills[0].offers").value(2)).andExpect(jsonPath("$.cities.length()").value(1));
        asService("/internal/v1/jobs/market?location=Paris").andExpect(jsonPath("$.offers").value(0));
        mockMvc.perform(get("/internal/v1/jobs/market").with(as(contact, "RECRUITER"))).andExpect(status().isForbidden());
    }

    @Test
    void onlyPublishedOffersUseASite() throws Exception {
        UUID site = UUID.randomUUID();
        for (JobStatus status : List.of(JobStatus.PUBLISHED, JobStatus.CLOSED)) {
            Job job = saveJob(companyId, "Offre", status);
            job.setSiteId(site);
            jobRepository.save(job);
        }
        asService("/internal/v1/jobs/site-usage?siteId=" + site).andExpect(jsonPath("$.publishedOffers").value(1));
        asService("/internal/v1/jobs/site-usage?siteId=" + UUID.randomUUID()).andExpect(jsonPath("$.publishedOffers").value(0));
    }
}
