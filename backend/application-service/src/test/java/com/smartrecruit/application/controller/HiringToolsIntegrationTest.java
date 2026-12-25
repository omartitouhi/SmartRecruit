package com.smartrecruit.application.controller;

import com.smartrecruit.application.dto.MatchScoreDto;
import com.smartrecruit.application.model.Application;
import com.smartrecruit.application.model.ApplicationStatus;
import com.smartrecruit.application.model.Interview;
import com.smartrecruit.application.model.InterviewMode;
import com.smartrecruit.application.model.InterviewStatus;
import com.smartrecruit.application.support.ApiTestSupport;
import com.smartrecruit.application.support.FakeServices;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.test.web.servlet.ResultActions;

import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.List;
import java.util.UUID;
import java.util.stream.IntStream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.nullValue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** Screening answers (BE-JOB-09), signature and suggested slots (BE-COMP-09), CSV export (BE-DASH-04), internal reads. */
class HiringToolsIntegrationTest extends ApiTestSupport {

    private static final long DAY = 86_400;

    private final UUID recruiter = UUID.randomUUID();
    private final UUID stranger = UUID.randomUUID();
    private final UUID company = UUID.randomUUID();
    private final UUID candidate = UUID.randomUUID();
    private final UUID job = UUID.randomUUID();
    private final UUID service = new UUID(0, 0);

    @BeforeEach
    void stubs() {
        stubCompanyOf(recruiter, company);
        stubCompanyOf(stranger, UUID.randomUUID());
        stubJob(job, company, "PUBLISHED", Instant.now());
        stubReadiness(candidate, true, true, null);
        FakeServices.on("POST /internal/v1/audit-events", 201, "");
    }

    private Application.ApplicationBuilder application(ApplicationStatus status) {
        return Application.builder().id(UUID.randomUUID()).jobId(job).candidateId(candidate).companyId(company).status(status)
                .appliedAt(Instant.parse("2026-03-01T08:00:00Z"));
    }

    private static MatchScoreDto score(double value) {
        return new MatchScoreDto(value, List.of());
    }

    private void settings(String json) {
        FakeServices.on("GET /internal/v1/recruiters/" + recruiter + "/settings", 200, json);
    }

    @Test
    void aWrongEliminatoryAnswerIsShownToTheTeamOnly() throws Exception {
        UUID question = UUID.randomUUID();
        FakeServices.on("GET /internal/v1/jobs/" + job, 200, ("{\"id\":\"%s\",\"companyId\":\"%s\",\"title\":\"Dev\",\"status\":\"PUBLISHED\","
                + "\"screeningQuestions\":[{\"id\":\"%s\",\"text\":\"Permis ?\",\"type\":\"YES_NO\",\"required\":true,\"expectedAnswer\":\"YES\"}]}")
                .formatted(job, company, question));
        String apply = "{\"jobId\":\"" + job + "\",\"answers\":[%s]}";

        call(post("/api/v1/applications"), candidate, "CANDIDATE", apply.formatted("")).andExpect(status().isBadRequest());
        call(post("/api/v1/applications"), candidate, "CANDIDATE",
                apply.formatted("{\"questionId\":\"%s\",\"answer\":\"NO\"}".formatted(question))).andExpect(status().isCreated())
                .andExpect(jsonPath("$.screeningAnswers[0].answer").value("NO"))
                .andExpect(jsonPath("$.screeningAnswers[0].matches").value(nullValue()))
                .andExpect(jsonPath("$.outOfCriteria").value(nullValue()));

        call(get("/api/v1/applications").param("jobId", job.toString()), recruiter, "RECRUITER", null)
                .andExpect(jsonPath("$[0].screeningAnswers[0].matches").value(false))
                .andExpect(jsonPath("$[0].outOfCriteria").value(true));
    }

    private String messageAfterReview(String message) throws Exception {
        Application saved = applications.save(application(ApplicationStatus.RECEIVED).build());
        call(patch("/api/v1/applications/" + saved.getId() + "/status"), recruiter, "RECRUITER",
                "{\"status\":\"IN_REVIEW\",\"message\":\"%s\"}".formatted(message)).andExpect(status().isOk());
        return applications.findById(saved.getId()).orElseThrow().getStatusHistory().getLast().getMessage();
    }

    @Test
    void theSignatureEndsTheMessageOnceAndOnlyWhenItFits() throws Exception {
        settings("{\"signature\":\"Léa, Acme\"}");

        assertThat(messageAfterReview("Merci")).isEqualTo("Merci\n\nLéa, Acme");
        assertThat(messageAfterReview("Merci. Léa, Acme")).isEqualTo("Merci. Léa, Acme");
        assertThat(messageAfterReview("x".repeat(1995))).isEqualTo("x".repeat(1995));
        assertThat(messageAfterReview(" ")).isNull();
    }

    private ResultActions suggestions(UUID caller, Application application, String minutes) throws Exception {
        return call(get("/api/v1/applications/" + application.getId() + "/interview/suggestions").param("durationMinutes", minutes),
                caller, "RECRUITER", null);
    }

    private void confirmed(Instant at, UUID proposedBy, Integer minutes) {
        applications.save(application(ApplicationStatus.INTERVIEW).candidateId(UUID.randomUUID()).interview(Interview.builder()
                .scheduledAt(at).durationMinutes(minutes).mode(InterviewMode.PHONE).status(InterviewStatus.CONFIRMED)
                .proposedBy(proposedBy).build()).build());
    }

    @Test
    void suggestedSlotsAvoidTheInterviewsOfTheRecruiter() throws Exception {
        settings("{\"timeZone\":\"UTC\",\"availability\":[" + String.join(",", IntStream.rangeClosed(1, 7)
                .mapToObj(day -> "{\"day\":%d,\"start\":\"09:00\",\"end\":\"10:00\"}".formatted(day)).toList()) + "]}");
        Application application = applications.save(application(ApplicationStatus.INTERVIEW).build());
        Instant start = LocalDate.now(ZoneOffset.UTC).plusDays(3).atTime(9, 0).toInstant(ZoneOffset.UTC);
        confirmed(start, recruiter, null);
        confirmed(start.plusSeconds(DAY), null, 30);
        confirmed(start.plusSeconds(2 * DAY), UUID.randomUUID(), 60);

        String found = suggestions(recruiter, application, "60").andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(10)).andReturn().getResponse().getContentAsString();

        assertThat(found).doesNotContain(start.toString(), start.plusSeconds(DAY).toString())
                .contains(start.plusSeconds(2 * DAY).toString());
    }

    @Test
    void suggestionsNeedAnAvailabilityTheRightCompanyAndTheInterviewStage() throws Exception {
        Application application = applications.save(application(ApplicationStatus.INTERVIEW).build());
        suggestions(recruiter, application, "60").andExpect(status().isOk()).andExpect(jsonPath("$.length()").value(0));
        settings("{\"signature\":null}");
        suggestions(recruiter, application, "60").andExpect(jsonPath("$.length()").value(0));

        suggestions(stranger, application, "60").andExpect(status().isForbidden());
        suggestions(recruiter, application, "10").andExpect(status().isBadRequest());
        suggestions(recruiter, applications.save(application(ApplicationStatus.IN_REVIEW).build()), "60").andExpect(status().isConflict());
    }

    private ResultActions export(UUID caller, String role, UUID jobId) throws Exception {
        return call(get("/api/v1/applications/export").param("jobId", jobId.toString()), caller, role, null);
    }

    @Test
    void theExportHidesAnonymousCandidatesAndNeutralizesFormulas() throws Exception {
        UUID formula = UUID.randomUUID();
        UUID separator = UUID.randomUUID();
        stubName(candidate, "Lina", "Ben Ali");
        stubName(formula, "=1+1", "X");
        stubName(separator, "Jean;", "D'Arc");
        applications.save(application(ApplicationStatus.IN_REVIEW).matchScore(score(90.5)).anonymous(true).build());
        applications.save(application(ApplicationStatus.INTERVIEW).matchScore(score(80)).anonymous(true).build());
        applications.save(application(ApplicationStatus.REJECTED).matchScore(score(70)).candidateId(formula).build());
        applications.save(application(ApplicationStatus.ACCEPTED).matchScore(score(60)).candidateId(separator).build());
        applications.save(application(ApplicationStatus.RECEIVED).candidateId(UUID.randomUUID()).build());

        String csv = export(recruiter, "RECRUITER", job).andExpect(status().isOk()).andReturn().getResponse()
                .getContentAsString(StandardCharsets.UTF_8);

        assertThat(csv).isEqualTo("\uFEFFNom;Statut;Score;Date de candidature;Étape\r\n"
                + "Candidat n°1;En revue;90,5;2026-03-01;En revue\r\n"
                + "Lina Ben Ali;Entretien;80,0;2026-03-01;Entretien\r\n"
                + "'=1+1 X;Non retenue;70,0;2026-03-01;\r\n"
                + "\"Jean; D'Arc\";Acceptée;60,0;2026-03-01;\r\n"
                + "Compte supprimé;Reçue;;2026-03-01;\r\n");
    }

    @Test
    void theExportFollowsTheAccessRulesOfTheList() throws Exception {
        export(stranger, "RECRUITER", job).andExpect(status().isForbidden());
        export(candidate, "CANDIDATE", job).andExpect(status().isForbidden());
        export(recruiter, "RECRUITER", UUID.randomUUID()).andExpect(status().isNotFound());
        export(UUID.randomUUID(), "ADMIN", job).andExpect(status().isOk());
    }

    private void identityHidden(UUID fromCompany, boolean expected) throws Exception {
        call(get("/internal/v1/applications/identity").param("candidateId", candidate.toString())
                .param("companyId", fromCompany.toString()), service, "SERVICE", null).andExpect(status().isOk())
                .andExpect(jsonPath("$.*").value(expected));
        call(get("/internal/v1/applications/hidden-candidates").param("companyId", fromCompany.toString()), service, "SERVICE", null)
                .andExpect(status().isOk()).andExpect(jsonPath("$.length()").value(expected ? 1 : 0));
    }

    @Test
    void theIdentityIsHiddenUntilAnotherActiveApplicationRevealsIt() throws Exception {
        identityHidden(company, false);
        applications.save(application(ApplicationStatus.IN_REVIEW).anonymous(true).build());
        identityHidden(company, true);
        identityHidden(UUID.randomUUID(), false);
        applications.save(application(ApplicationStatus.WITHDRAWN).anonymous(false).build());
        identityHidden(company, true);
        applications.save(application(ApplicationStatus.RECEIVED).anonymous(false).build());
        identityHidden(company, false);
    }

    @Test
    void aWithdrawnApplicationDoesNotCountAsApplied() throws Exception {
        for (ApplicationStatus status : new ApplicationStatus[]{ApplicationStatus.WITHDRAWN, ApplicationStatus.RECEIVED}) {
            applications.save(application(status).build());
            call(get("/internal/v1/applications/applied").param("candidateId", candidate.toString()).param("jobId", job.toString()),
                    service, "SERVICE", null).andExpect(jsonPath("$.applied").value(status == ApplicationStatus.RECEIVED));
        }
    }

    private ResultActions funnel(UUID ofCompany, UUID ofJob, String role) throws Exception {
        var request = get("/internal/v1/applications/funnel").param("companyId", ofCompany.toString());
        return call(ofJob == null ? request : request.param("jobId", ofJob.toString()), service, role, null);
    }

    @Test
    void theFunnelIsThatOfOneCompanyOrOneOfItsOffers() throws Exception {
        applications.save(application(ApplicationStatus.RECEIVED).build());
        applications.save(application(ApplicationStatus.REJECTED).jobId(UUID.randomUUID()).build());
        applications.save(application(ApplicationStatus.WITHDRAWN).build());

        funnel(company, null, "SERVICE").andExpect(jsonPath("$.steps[0].reached").value(2)).andExpect(jsonPath("$.rejected").value(1));
        funnel(company, job, "SERVICE").andExpect(jsonPath("$.steps[0].reached").value(1));
        funnel(UUID.randomUUID(), job, "SERVICE").andExpect(jsonPath("$.steps[0].reached").value(0));
        funnel(company, null, "RECRUITER").andExpect(status().isForbidden());
    }

    @Test
    void anApiKeyOnlyReadsTheApplicationsOfItsCompany() throws Exception {
        applications.save(application(ApplicationStatus.RECEIVED).matchScore(score(80)).build());
        applications.save(application(ApplicationStatus.RECEIVED).companyId(UUID.randomUUID()).build());

        call(get("/api/public/v1/applications"), company, "PARTNER", null).andExpect(status().isOk())
                .andExpect(jsonPath("$.totalElements").value(1)).andExpect(jsonPath("$.content[0].matchScore").value(80.0));
        call(get("/api/public/v1/applications").param("jobId", job.toString()), UUID.randomUUID(), "PARTNER", null)
                .andExpect(jsonPath("$.totalElements").value(0));
        call(get("/api/public/v1/applications").param("size", "101"), company, "PARTNER", null).andExpect(status().isBadRequest());
        call(get("/api/public/v1/applications"), recruiter, "RECRUITER", null).andExpect(status().isForbidden());
    }
}
