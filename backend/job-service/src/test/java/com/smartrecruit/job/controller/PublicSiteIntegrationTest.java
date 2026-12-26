package com.smartrecruit.job.controller;

import com.jayway.jsonpath.DocumentContext;
import com.jayway.jsonpath.JsonPath;
import com.smartrecruit.job.model.Job;
import com.smartrecruit.job.model.JobStatus;
import com.smartrecruit.job.model.WorkMode;
import com.smartrecruit.job.support.JobApiTest;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;

import javax.xml.parsers.DocumentBuilderFactory;
import java.io.ByteArrayInputStream;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** BE-JOB-25 — job board for visitors, markup of the offer pages, sitemap and XML feed. */
class PublicSiteIntegrationTest extends JobApiTest {

    private final UUID companyId = UUID.randomUUID();

    @BeforeEach
    void company() {
        BACKENDS.respond("/internal/v1/companies", 200, """
                [{"id": "%s", "name": "Acme & Fils", "logoUrl": "https://acme.tn/logo.png", "plan": "FREE", "slug": "acme",
                  "website": "https://acme.tn"}]""".formatted(companyId));
    }

    private String read(String path) throws Exception {
        return mockMvc.perform(get(path)).andExpect(status().isOk()).andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8);
    }

    private org.w3c.dom.Document xml(String path) throws Exception {
        return DocumentBuilderFactory.newInstance().newDocumentBuilder()
                .parse(new ByteArrayInputStream(read(path).getBytes(StandardCharsets.UTF_8)));
    }

    private Job offer(String title) {
        Job job = saveJob(companyId, title, JobStatus.PUBLISHED);
        job.setLocation("12 rue du Lac, Tunis");
        job.setSalaryMin(2000);
        job.setSalaryMax(3000);
        job.setApplicationDeadline(LocalDate.parse("2027-01-31"));
        job.setMissions("Première ligne\nDeuxième ligne\n\n</script><b>Fin</b>\u0001");
        return jobRepository.save(job);
    }

    @Test
    void visitorsSearchPublishedOffersOnly() throws Exception {
        saveJob(companyId, "Visible", JobStatus.PUBLISHED);
        for (JobStatus hidden : new JobStatus[]{JobStatus.DRAFT, JobStatus.CLOSED, JobStatus.MODERATED}) {
            saveJob(companyId, "Caché", hidden);
            mockMvc.perform(get("/api/v1/jobs").param("status", hidden.name())).andExpect(status().isOk())
                    .andExpect(jsonPath("$.totalElements").value(1)).andExpect(jsonPath("$.content[0].title").value("Visible"));
        }
        mockMvc.perform(get("/api/v1/jobs").param("companyId", companyId.toString()).param("keyword", "visi"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.totalElements").value(1))
                .andExpect(jsonPath("$.content[0].saved").isEmpty());
        mockMvc.perform(get("/api/v1/jobs/facets")).andExpect(status().isOk())
                .andExpect(jsonPath("$.locations[0].count").value(1));
        mockMvc.perform(get("/api/v1/jobs").param("companyId", "me")).andExpect(status().isUnauthorized());
        mockMvc.perform(post("/api/v1/jobs").contentType(MediaType.APPLICATION_JSON).content("{}")).andExpect(status().isUnauthorized());
    }

    @Test
    void anOfferPageCarriesTheMarkupOfGoogle() throws Exception {
        Job job = offer("Dev \"Java\"");
        String head = read("/api/v1/jobs/" + job.getId() + "/page-head");
        assertThat(head).contains("<title>Dev &quot;Java&quot; · Acme &amp; Fils · 12 rue du Lac, Tunis</title>")
                .contains("<link rel=\"canonical\" href=\"http://localhost:5173/jobs/" + job.getId() + "\">")
                .doesNotContain("noindex");
        assertThat(head.split("</script>", -1)).as("the offer cannot close the script").hasSize(2);

        String start = "<script type=\"application/ld+json\">";
        DocumentContext posting = JsonPath.parse(head.substring(head.indexOf(start) + start.length(), head.indexOf("</script>")));
        assertThat(posting.<String>read("$['@type']")).isEqualTo("JobPosting");
        assertThat(posting.<String>read("$.title")).isEqualTo("Dev \"Java\"");
        assertThat(posting.<String>read("$.description")).contains("<p>Première ligne<br>Deuxième ligne</p>")
                .contains("&lt;b&gt;Fin&lt;/b&gt;").contains("<li>Spring</li>").contains("Contrat : CDI");
        assertThat(posting.<String>read("$.datePosted")).isEqualTo("2026-10-01T09:00:00Z");
        assertThat(posting.<String>read("$.validThrough")).isEqualTo("2027-01-31T23:59:59Z");
        assertThat(posting.<String>read("$.employmentType")).isEqualTo("FULL_TIME");
        assertThat(posting.<String>read("$.hiringOrganization.name")).isEqualTo("Acme & Fils");
        assertThat(posting.<String>read("$.jobLocation.address.streetAddress")).isEqualTo("12 rue du Lac");
        assertThat(posting.<String>read("$.jobLocation.address.addressCountry")).isEqualTo("TN");
        assertThat(posting.<Integer>read("$.baseSalary.value.maxValue")).isEqualTo(3000);
        assertThat(head).doesNotContain("TELECOMMUTE");

        assertThat(read("/api/v1/jobs/" + job.getId() + "/page-content")).startsWith("<h1>Dev &quot;Java&quot;</h1>").doesNotContain("<script");

        job.setWorkMode(WorkMode.REMOTE);
        jobRepository.save(job);
        assertThat(read("/api/v1/jobs/" + job.getId() + "/page-head")).contains("\"jobLocationType\":\"TELECOMMUTE\"");
    }

    @Test
    void anOfferOfflineIsNotIndexed() throws Exception {
        for (JobStatus hidden : new JobStatus[]{JobStatus.DRAFT, JobStatus.CLOSED, JobStatus.MODERATED}) {
            Job job = saveJob(companyId, "Caché", hidden);
            assertThat(read("/api/v1/jobs/" + job.getId() + "/page-head")).contains("noindex").doesNotContain("Caché").doesNotContain("JobPosting");
            assertThat(read("/api/v1/jobs/" + job.getId() + "/page-content")).isEmpty();
        }
        assertThat(read("/api/v1/jobs/" + UUID.randomUUID() + "/page-head")).contains("noindex");
    }

    @Test
    void withoutTheCompanyThePageHasNoInvalidMarkup() throws Exception {
        Job job = offer("Dev");
        BACKENDS.respond("/internal/v1/companies", 500, "");
        assertThat(read("/api/v1/jobs/" + job.getId() + "/page-head")).contains("<title>Dev · ").doesNotContain("JobPosting");
    }

    @Test
    void theFeedListsTheOffersOnline() throws Exception {
        Job job = offer("Dev");
        saveJob(UUID.randomUUID(), "Ailleurs", JobStatus.PUBLISHED);
        saveJob(companyId, "Brouillon", JobStatus.DRAFT);

        assertThat(xml("/api/v1/jobs/feed.xml").getElementsByTagName("job").getLength()).isEqualTo(2);
        org.w3c.dom.Document feed = xml("/api/v1/jobs/feed.xml?companyId=" + companyId);
        assertThat(feed.getElementsByTagName("job").getLength()).isEqualTo(1);
        assertThat(text(feed, "referencenumber")).isEqualTo(job.getId().toString());
        assertThat(text(feed, "company")).isEqualTo("Acme & Fils");
        assertThat(text(feed, "url")).isEqualTo("http://localhost:5173/jobs/" + job.getId() + "?src=feed");
        assertThat(text(feed, "description")).contains("<p>Première ligne<br>");
        assertThat(text(feed, "salary")).isEqualTo("2000 - 3000 TND per month");
        assertThat(text(feed, "expirationdate")).isEqualTo("2027-01-31");
    }

    @Test
    void theFeedGoesPastOneBatch() throws Exception {
        for (int i = 0; i < 101; i++) {
            saveJob(companyId, "Offre " + i, JobStatus.PUBLISHED);
        }
        assertThat(xml("/api/v1/jobs/feed.xml").getElementsByTagName("job").getLength()).isEqualTo(101);
    }

    private static String text(org.w3c.dom.Document document, String tag) {
        return document.getElementsByTagName(tag).item(0).getTextContent();
    }

    @Test
    void theSitemapListsThePublicPages() throws Exception {
        Job job = offer("Dev");
        saveJob(companyId, "Fermée", JobStatus.CLOSED);
        String sitemap = read("/api/v1/jobs/sitemap.xml");
        assertThat(sitemap).contains("<loc>http://localhost:5173/jobs</loc>").contains("<loc>http://localhost:5173/careers/acme</loc>")
                .contains("<loc>http://localhost:5173/jobs/" + job.getId() + "</loc><lastmod>2026-10-01T09:00:00Z</lastmod>");
        assertThat(sitemap.split("<url>")).hasSize(5);
        xml("/api/v1/jobs/sitemap.xml");
        assertThat(read("/api/v1/jobs/robots.txt")).contains("Sitemap: http://localhost:5173/sitemap.xml").doesNotContain("Disallow: /api");
    }
}
