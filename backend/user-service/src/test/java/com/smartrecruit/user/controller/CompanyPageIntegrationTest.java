package com.smartrecruit.user.controller;

import com.jayway.jsonpath.JsonPath;
import com.smartrecruit.user.repository.CompanyPhotoRepository;
import com.smartrecruit.user.repository.CompanyRepository;
import com.smartrecruit.user.security.InternalIdentityVerifier;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;

import java.io.IOException;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.time.Year;
import java.util.Arrays;
import java.util.List;
import java.util.UUID;
import java.util.stream.Collectors;
import java.util.stream.IntStream;

import static com.smartrecruit.user.support.GatewayIdentity.as;
import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.hasSize;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** Company page: BE-COMP-11 (brand), 12 (key facts), 13 (sites), 15 (photos, video, values, testimonials), 16 (stack). */
@SpringBootTest
@AutoConfigureMockMvc
class CompanyPageIntegrationTest {

    private static final UUID SERVICE_ID = new UUID(0, 0);
    private static final byte[] PNG = {(byte) 0x89, 'P', 'N', 'G', '\r', '\n', 0x1A, '\n', 1, 2, 3};
    private static final byte[] JPEG = {(byte) 0xFF, (byte) 0xD8, (byte) 0xFF, 1, 2, 3};

    /** job-service and ai-service at once. */
    private static final HttpServer SERVICES;
    private static volatile int jobStatus = 200;
    private static volatile int publishedOffers;
    private static volatile int aiStatus = 200;

    static {
        try {
            SERVICES = HttpServer.create(new InetSocketAddress("localhost", 0), 0);
        } catch (IOException e) {
            throw new IllegalStateException(e);
        }
        SERVICES.createContext("/", exchange -> {
            exchange.getRequestBody().readAllBytes();
            boolean service = "SERVICE".equals(exchange.getRequestHeaders().getFirst(InternalIdentityVerifier.USER_ROLE));
            boolean ai = exchange.getRequestURI().getPath().equals("/api/v1/ai/skills/normalize");
            int code = service ? ai ? aiStatus : jobStatus : 403;
            byte[] body = (ai ? "{\"skills\": [\"Node.js\", \"node.js\", \"PostgreSQL\"]}"
                    : "{\"publishedOffers\": " + publishedOffers + "}").getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().add("Content-Type", "application/json");
            exchange.sendResponseHeaders(code, body.length);
            exchange.getResponseBody().write(body);
            exchange.close();
        });
        SERVICES.start();
    }

    @DynamicPropertySource
    static void pointToFakes(DynamicPropertyRegistry registry) {
        String uri = "http://localhost:" + SERVICES.getAddress().getPort();
        registry.add("gdpr.erasure.job-service-uri", () -> uri);
        registry.add("gdpr.erasure.ai-service-uri", () -> uri);
    }

    @AfterAll
    static void stop() {
        SERVICES.stop(0);
    }

    @Autowired
    private MockMvc mockMvc;
    @Autowired
    private InternalIdentityVerifier verifier;
    @Autowired
    private CompanyRepository companies;
    @Autowired
    private CompanyPhotoRepository photos;

    private final UUID recruiter = UUID.randomUUID();
    private final UUID outsider = UUID.randomUUID();
    private String id;

    @BeforeEach
    void setUp() throws Exception {
        photos.deleteAll();
        companies.deleteAll();
        jobStatus = 200;
        aiStatus = 200;
        publishedOffers = 0;
        id = create(recruiter, "{\"name\": \"Acme\", \"sector\": \"IT\"}");
    }

    private String create(UUID account, String json) throws Exception {
        return JsonPath.read(mockMvc.perform(post("/api/v1/users/companies").with(as(verifier, account, "RECRUITER"))
                        .contentType(MediaType.APPLICATION_JSON).content(json))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8), "$.id");
    }

    private ResultActions change(String json) throws Exception {
        return mockMvc.perform(patch("/api/v1/users/companies/" + id).with(as(verifier, recruiter, "RECRUITER"))
                .contentType(MediaType.APPLICATION_JSON).content(json));
    }

    private ResultActions visit() throws Exception {
        return mockMvc.perform(get("/api/v1/users/companies/" + id)).andExpect(status().isOk());
    }

    @Test
    void brandAndKeyFactsArePublic() throws Exception {
        change("""
                {"bannerUrl": "https://acme.test/b.png", "tagline": " Construire ensemble ", "brandColor": "#1A73E8",
                 "size": "51-200", "foundedYear": 2012, "website": "https://acme.test",
                 "socialLinks": {"linkedin": "https://www.linkedin.com/company/acme", "github": ""}}""")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.members[0]").value(recruiter.toString()));

        visit().andExpect(jsonPath("$.bannerUrl").value("https://acme.test/b.png"))
                .andExpect(jsonPath("$.tagline").value("Construire ensemble"))
                .andExpect(jsonPath("$.brandColor").value("#1a73e8"))
                .andExpect(jsonPath("$.size").value("51-200"))
                .andExpect(jsonPath("$.foundedYear").value(2012))
                .andExpect(jsonPath("$.website").value("https://acme.test"))
                .andExpect(jsonPath("$.socialLinks.linkedin").value("https://www.linkedin.com/company/acme"))
                .andExpect(jsonPath("$.socialLinks.length()").value(1));

        change("{\"tagline\": null, \"brandColor\": null, \"foundedYear\": null, \"size\": null, \"website\": null, \"socialLinks\": null}")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.brandColor").doesNotExist())
                .andExpect(jsonPath("$.socialLinks.length()").value(0));
    }

    @Test
    void aNewCompanyCanBeCreatedWithItsBrandAndHasEmptyLists() throws Exception {
        UUID other = UUID.randomUUID();
        id = create(other, "{\"name\": \"Globex\", \"sector\": \"IT\", \"brandColor\": \"#ff0000\", \"values\": [\"Audace\"]}");
        visit().andExpect(jsonPath("$.brandColor").value("#ff0000")).andExpect(jsonPath("$.values[0]").value("Audace"))
                .andExpect(jsonPath("$.photos", hasSize(0))).andExpect(jsonPath("$.sites", hasSize(0)))
                .andExpect(jsonPath("$.testimonials", hasSize(0))).andExpect(jsonPath("$.technologies", hasSize(0)));
    }

    @Test
    void invalidBrandAndFactsGet400WithFieldErrors() throws Exception {
        change("""
                {"brandColor": "red", "tagline": "%s", "size": "42", "foundedYear": %d, "website": "http://acme.test",
                 "socialLinks": {"linkedin": "http://linkedin.com/x", "myspace": "https://myspace.com/x"}}"""
                .formatted("t".repeat(151), Year.now().getValue() + 1))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.fieldErrors.brandColor").isNotEmpty())
                .andExpect(jsonPath("$.fieldErrors.tagline").isNotEmpty())
                .andExpect(jsonPath("$.fieldErrors.size").isNotEmpty())
                .andExpect(jsonPath("$.fieldErrors.foundedYear").value(containsString("futur")))
                .andExpect(jsonPath("$.fieldErrors.website").isNotEmpty())
                .andExpect(jsonPath("$.fieldErrors['socialLinks.linkedin']").isNotEmpty())
                .andExpect(jsonPath("$.fieldErrors['socialLinks.myspace']").isNotEmpty());
        change("{\"foundedYear\": " + Year.now().getValue() + "}").andExpect(status().isOk());
        change("{\"foundedYear\": 1799}").andExpect(status().isBadRequest());
        change("{\"brandColor\": \"#12345\"}").andExpect(status().isBadRequest());
    }

    @Test
    void valuesTestimonialsAndVideoAreStoredInOrder() throws Exception {
        change("""
                {"values": ["Audace", "audace", "Entraide"], "videoUrl": "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
                 "testimonials": [{"name": "Sana", "jobTitle": "Développeuse", "text": "Une équipe soudée."},
                                  {"name": "Ali", "jobTitle": "Designer", "text": "J'apprends chaque jour."}]}""")
                .andExpect(status().isOk());
        visit().andExpect(jsonPath("$.values.length()").value(2)).andExpect(jsonPath("$.values[1]").value("Entraide"))
                .andExpect(jsonPath("$.videoUrl").value("https://www.youtube.com/watch?v=dQw4w9WgXcQ"))
                .andExpect(jsonPath("$.testimonials[0].name").value("Sana"))
                .andExpect(jsonPath("$.testimonials[1].jobTitle").value("Designer"))
                .andExpect(jsonPath("$.testimonials[1].text").value("J'apprends chaque jour."));

        change("{\"testimonials\": [{\"name\": \"\", \"jobTitle\": \"x\", \"text\": \"y\"}]}").andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.fieldErrors['testimonials[0].name']").isNotEmpty());
    }

    @Test
    void onlyYoutubeAndVimeoVideosAreAccepted() throws Exception {
        for (String url : List.of("https://youtu.be/dQw4w9WgXcQ?t=3", "https://youtube.com/shorts/dQw4w9WgXcQ",
                "https://vimeo.com/76979871", "https://player.vimeo.com/video/76979871")) {
            change("{\"videoUrl\": \"" + url + "\"}").andExpect(status().isOk());
        }
        for (String url : List.of("https://evil.test/watch?v=dQw4w9WgXcQ", "http://youtu.be/dQw4w9WgXcQ",
                "https://youtube.com.evil.test/watch?v=dQw4w9WgXcQ", "https://www.dailymotion.com/video/x1", "https://vimeo.com/about")) {
            change("{\"videoUrl\": \"" + url + "\"}").andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.fieldErrors.videoUrl").isNotEmpty());
        }
    }

    @Test
    void technologiesFollowTheSkillsCatalogue() throws Exception {
        change("{\"technologies\": [\"nodejs\", \"Node\", \"postgres\"]}").andExpect(status().isOk())
                .andExpect(jsonPath("$.technologies.length()").value(2))
                .andExpect(jsonPath("$.technologies[0]").value("Node.js"))
                .andExpect(jsonPath("$.technologies[1]").value("PostgreSQL"));

        aiStatus = 500;
        change("{\"technologies\": [\"nodejs\"]}").andExpect(status().isOk())
                .andExpect(jsonPath("$.technologies[0]").value("nodejs"));

        String tooMany = IntStream.range(0, 31).mapToObj(i -> "\"t" + i + "\"").collect(Collectors.joining(","));
        change("{\"technologies\": [" + tooMany + "]}").andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.fieldErrors.technologies").isNotEmpty());
    }

    // ------------------------------------------------------------------ sites

    private static final String LAC = "{\"name\": \"Siège\", \"address\": \"12 rue du Lac\", \"city\": \"Tunis\"}";

    private ResultActions addSite(UUID account, String json) throws Exception {
        return mockMvc.perform(post("/api/v1/users/companies/" + id + "/sites").with(as(verifier, account, "RECRUITER"))
                .contentType(MediaType.APPLICATION_JSON).content(json));
    }

    private ResultActions deleteSite(UUID account, String siteId) throws Exception {
        return mockMvc.perform(delete("/api/v1/users/companies/" + id + "/sites/" + siteId)
                .with(as(verifier, account, "RECRUITER")));
    }

    @Test
    void membersManageTheSites() throws Exception {
        String site = JsonPath.read(addSite(recruiter, LAC).andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString(), "$.id");
        addSite(recruiter, LAC.replace("Tunis", "Sfax")).andExpect(status().isCreated());
        mockMvc.perform(put("/api/v1/users/companies/" + id + "/sites/" + site).with(as(verifier, recruiter, "RECRUITER"))
                        .contentType(MediaType.APPLICATION_JSON).content(LAC.replace("12", "14")))
                .andExpect(status().isOk()).andExpect(jsonPath("$.address").value("14 rue du Lac"));
        visit().andExpect(jsonPath("$.sites[0].id").value(site)).andExpect(jsonPath("$.sites[1].city").value("Sfax"));

        addSite(outsider, LAC).andExpect(status().isForbidden());
        deleteSite(outsider, site).andExpect(status().isForbidden());
        addSite(recruiter, "{\"name\": \" \", \"address\": \"x\"}").andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.fieldErrors.name").isNotEmpty()).andExpect(jsonPath("$.fieldErrors.city").isNotEmpty());

        deleteSite(recruiter, site).andExpect(status().isNoContent());
        visit().andExpect(jsonPath("$.sites", hasSize(1))).andExpect(jsonPath("$.sites[0].city").value("Sfax"));
        deleteSite(recruiter, site).andExpect(status().isNotFound());
    }

    @Test
    void aSiteUsedByAPublishedOfferCannotBeDeleted() throws Exception {
        String site = JsonPath.read(addSite(recruiter, LAC).andReturn().getResponse().getContentAsString(), "$.id");
        publishedOffers = 1;
        deleteSite(recruiter, site).andExpect(status().isConflict());
        jobStatus = 500;
        deleteSite(recruiter, site).andExpect(status().isServiceUnavailable());
        visit().andExpect(jsonPath("$.sites", hasSize(1)));
    }

    @Test
    void servicesReadASiteOfItsOwnCompanyOnly() throws Exception {
        String site = JsonPath.read(addSite(recruiter, LAC).andReturn().getResponse().getContentAsString(), "$.id");
        mockMvc.perform(get("/internal/v1/companies/" + id + "/sites/" + site).with(as(verifier, SERVICE_ID, "SERVICE")))
                .andExpect(status().isOk()).andExpect(jsonPath("$.city").value("Tunis"));
        mockMvc.perform(get("/internal/v1/companies/" + UUID.randomUUID() + "/sites/" + site)
                .with(as(verifier, SERVICE_ID, "SERVICE"))).andExpect(status().isNotFound());
        mockMvc.perform(get("/internal/v1/companies/" + id + "/sites/" + site).with(as(verifier, recruiter, "RECRUITER")))
                .andExpect(status().isForbidden());
    }

    // ------------------------------------------------------------------ photos

    private ResultActions addPhoto(UUID account, byte[] bytes) throws Exception {
        return mockMvc.perform(multipart("/api/v1/users/companies/" + id + "/photos")
                .file(new MockMultipartFile("file", "p.png", "image/png", bytes)).with(as(verifier, account, "RECRUITER")));
    }

    private ResultActions reorder(String ids) throws Exception {
        return mockMvc.perform(put("/api/v1/users/companies/" + id + "/photos/order").with(as(verifier, recruiter, "RECRUITER"))
                .contentType(MediaType.APPLICATION_JSON).content("{\"photoIds\": " + ids + "}"));
    }

    @Test
    void photosAreReadByVisitorsInTheChosenOrder() throws Exception {
        addPhoto(recruiter, PNG).andExpect(status().isCreated());
        String body = addPhoto(recruiter, JPEG).andExpect(status().isCreated()).andExpect(jsonPath("$.length()").value(2))
                .andReturn().getResponse().getContentAsString();
        String first = JsonPath.read(body, "$[0].id");
        String second = JsonPath.read(body, "$[1].id");

        mockMvc.perform(get(JsonPath.<String>read(body, "$[1].url"))).andExpect(status().isOk())
                .andExpect(content().contentType("image/jpeg")).andExpect(content().bytes(JPEG))
                .andExpect(header().string("Cache-Control", containsString("public")))
                .andExpect(header().string("X-Content-Type-Options", "nosniff"));

        reorder("[\"" + second + "\", \"" + first + "\"]").andExpect(status().isOk());
        visit().andExpect(jsonPath("$.photos[0].id").value(second)).andExpect(jsonPath("$.photos[1].id").value(first));
        reorder("[\"" + second + "\"]").andExpect(status().isBadRequest());
        reorder("[\"" + second + "\", \"" + second + "\"]").andExpect(status().isBadRequest());
        reorder("null").andExpect(status().isBadRequest());

        mockMvc.perform(delete("/api/v1/users/companies/" + id + "/photos/" + second).with(as(verifier, recruiter, "RECRUITER")))
                .andExpect(status().isNoContent());
        visit().andExpect(jsonPath("$.photos", hasSize(1))).andExpect(jsonPath("$.photos[0].id").value(first));
        mockMvc.perform(get("/api/v1/users/companies/" + id + "/photos/" + second)).andExpect(status().isNotFound());
        assertThat(photos.count()).isEqualTo(1);
    }

    @Test
    void webpIsRecognisedButOtherRiffFilesAreRefused() throws Exception {
        String body = addPhoto(recruiter, "RIFF1234WEBPVP8 ".getBytes(StandardCharsets.US_ASCII)).andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString();
        mockMvc.perform(get(JsonPath.<String>read(body, "$[0].url"))).andExpect(content().contentType("image/webp"));
        addPhoto(recruiter, "RIFF1234WAVEfmt ".getBytes(StandardCharsets.US_ASCII)).andExpect(status().isBadRequest());
        addPhoto(recruiter, "RIFF".getBytes(StandardCharsets.US_ASCII)).andExpect(status().isBadRequest());
    }

    @Test
    void aPhotoCannotBeDeletedThroughAnotherCompany() throws Exception {
        String photo = JsonPath.read(addPhoto(recruiter, PNG).andReturn().getResponse().getContentAsString(), "$[0].id");
        String other = create(outsider, "{\"name\": \"Globex\", \"sector\": \"IT\"}");
        mockMvc.perform(delete("/api/v1/users/companies/" + other + "/photos/" + photo).with(as(verifier, outsider, "RECRUITER")))
                .andExpect(status().isNotFound());
        assertThat(photos.count()).isEqualTo(1);
    }

    @Test
    void aPhotoRequestWithoutFileIsRefused() throws Exception {
        mockMvc.perform(multipart("/api/v1/users/companies/" + id + "/photos").with(as(verifier, recruiter, "RECRUITER")))
                .andExpect(status().isBadRequest());
    }

    @Test
    void photosAreLimitedInTypeSizeAndNumber() throws Exception {
        addPhoto(recruiter, "<svg/>".getBytes(StandardCharsets.UTF_8)).andExpect(status().isBadRequest());
        addPhoto(recruiter, new byte[0]).andExpect(status().isBadRequest());
        addPhoto(recruiter, Arrays.copyOf(PNG, 2 * 1024 * 1024 + 1)).andExpect(status().isContentTooLarge());
        addPhoto(outsider, PNG).andExpect(status().isForbidden());
        assertThat(photos.count()).isZero();

        addPhoto(recruiter, Arrays.copyOf(PNG, 2 * 1024 * 1024)).andExpect(status().isCreated());
        for (int i = 1; i < 10; i++) {
            addPhoto(recruiter, PNG).andExpect(status().isCreated());
        }
        addPhoto(recruiter, PNG).andExpect(status().isConflict());
        assertThat(photos.count()).isEqualTo(10);
    }

    @Test
    void visitorsCannotReachAnythingElse() throws Exception {
        for (String path : List.of("/api/v1/users/companies/me", "/api/v1/users/companies/" + id + "/invitations")) {
            mockMvc.perform(get(path)).andExpect(status().isUnauthorized());
        }
        mockMvc.perform(delete("/api/v1/users/companies/" + id + "/photos/" + UUID.randomUUID()))
                .andExpect(status().isUnauthorized());
        mockMvc.perform(patch("/api/v1/users/companies/" + id).contentType(MediaType.APPLICATION_JSON).content("{}"))
                .andExpect(status().isUnauthorized());
    }
}
