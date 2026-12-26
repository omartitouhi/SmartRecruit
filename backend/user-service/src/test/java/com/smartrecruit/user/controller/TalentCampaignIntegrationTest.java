package com.smartrecruit.user.controller;

import com.jayway.jsonpath.JsonPath;
import com.smartrecruit.user.campaign.CampaignNotifier;
import com.smartrecruit.user.campaign.CampaignRecipientRepository;
import com.smartrecruit.user.campaign.TalentCampaignRepository;
import com.smartrecruit.user.model.Company;
import com.smartrecruit.user.repository.CandidateProfileRepository;
import com.smartrecruit.user.repository.CompanyRepository;
import com.smartrecruit.user.repository.TalentEntryRepository;
import com.smartrecruit.user.repository.TalentListRepository;
import com.smartrecruit.user.security.InternalIdentityVerifier;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;

import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

import static com.smartrecruit.user.support.GatewayIdentity.as;
import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.empty;
import static org.hamcrest.Matchers.hasSize;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.request;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** BE-CAMP-01, BE-CAMP-02: a company writes to its talent pool, the candidates answer. */
@SpringBootTest
@AutoConfigureMockMvc
class TalentCampaignIntegrationTest {

    private static final String ME = "/api/v1/users/candidates/me";
    private static final String LISTS = "/api/v1/users/talent-lists";
    private static final String SENT = "/api/v1/users/talent-campaigns";
    private static final String RECEIVED = ME + "/company-messages";

    @Autowired
    private MockMvc mockMvc;
    @Autowired
    private InternalIdentityVerifier verifier;
    @Autowired
    private CandidateProfileRepository profiles;
    @Autowired
    private CompanyRepository companies;
    @Autowired
    private TalentListRepository lists;
    @Autowired
    private TalentEntryRepository entries;

    @Autowired
    private TalentCampaignRepository campaigns;
    @Autowired
    private CampaignRecipientRepository recipients;
    @MockitoBean
    private CampaignNotifier notifier;

    private final UUID recruiter = UUID.randomUUID();
    private final UUID colleague = UUID.randomUUID();
    private final UUID stranger = UUID.randomUUID();
    private UUID alice;

    @BeforeEach
    void setUp() throws Exception {
        campaigns.deleteAll();
        recipients.deleteAll();
        entries.deleteAll();
        lists.deleteAll();
        profiles.deleteAll();
        companies.deleteAll();
        company("Acme", recruiter, colleague);
        company("Globex", stranger);
        alice = candidate("Alice", true);
    }

    private void company(String name, UUID... members) {
        companies.save(Company.builder().id(UUID.randomUUID()).name(name).sector("IT").members(new ArrayList<>(List.of(members))).build());
    }

    private ResultActions call(HttpMethod method, String url, UUID user, String role, String body) throws Exception {
        var request = request(method, url).with(as(verifier, user, role));
        return mockMvc.perform(body == null ? request : request.contentType(MediaType.APPLICATION_JSON).content(body));
    }

    private ResultActions recruiter(HttpMethod method, String url, String body) throws Exception {
        return call(method, url, recruiter, "RECRUITER", body);
    }

    private UUID candidate(String firstName, boolean searchable) throws Exception {
        UUID id = UUID.randomUUID();
        call(HttpMethod.PUT, ME, id, "CANDIDATE", """
                {"firstName": "%s", "lastName": "Test", "email": "%s@example.com", "location": "Tunis", "skills": ["Java"],
                 "experiences": [], "education": [], "languages": []}""".formatted(firstName, firstName)).andExpect(status().isCreated());
        visible(id, searchable);
        return id;
    }

    private void visible(UUID id, boolean searchable) throws Exception {
        call(HttpMethod.PUT, ME + "/visibility", id, "CANDIDATE",
                "{\"phone\": true, \"location\": true, \"expectedSalary\": true, \"searchable\": %s}".formatted(searchable))
                .andExpect(status().isOk());
    }

    private String createList(String name) throws Exception {
        String json = recruiter(HttpMethod.POST, LISTS, "{\"name\": \"%s\"}".formatted(name)).andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString();
        return LISTS + "/" + JsonPath.read(json, "$.id");
    }

    private void add(String list, UUID candidate, String tags) throws Exception {
        recruiter(HttpMethod.PUT, list + "/candidates/" + candidate, "{\"tags\": %s}".formatted(tags)).andExpect(status().isNoContent());
    }

    private static String message(String list, String tag) {
        return """
                {"listId": "%s", "tag": %s, "jobId": null, "subject": " Un poste Java ", "message": "Bonjour {prenom}, on recrute."}"""
                .formatted(list.substring(LISTS.length() + 1), tag == null ? "null" : "\"" + tag + "\"");
    }

    private String send(String list, String tag) throws Exception {
        String json = recruiter(HttpMethod.POST, SENT, message(list, tag)).andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString();
        return JsonPath.read(json, "$.campaign.id");
    }

    private String received(UUID candidate) throws Exception {
        return JsonPath.read(call(HttpMethod.GET, RECEIVED, candidate, "CANDIDATE", null).andReturn().getResponse().getContentAsString(), "$[0].id");
    }

    @Test
    void theCandidatesReadAndAnswerAndTheTeamFollows() throws Exception {
        String list = createList("Backend");
        UUID bilel = candidate("Bilel", true);
        add(list, alice, "[\"Java\"]");
        add(list, bilel, "[]");
        String campaign = send(list, null);
        verify(notifier).notify(any(), eq("COMPANY_MESSAGE"), eq("Acme vous a écrit : Un poste Java"), eq("/candidate/company-messages"));

        call(HttpMethod.GET, RECEIVED, alice, "CANDIDATE", null).andExpect(jsonPath("$", hasSize(1)))
                .andExpect(jsonPath("$[0].company").value("Acme")).andExpect(jsonPath("$[0].message").value("Bonjour Alice, on recrute."))
                .andExpect(jsonPath("$[0].readAt").isEmpty());
        call(HttpMethod.PUT, RECEIVED + "/" + received(bilel) + "/read", bilel, "CANDIDATE", null).andExpect(status().isNoContent());
        String reply = RECEIVED + "/" + received(alice) + "/reply";
        for (int i = 0; i < 2; i++) {
            call(HttpMethod.PUT, reply, alice, "CANDIDATE", "{\"reply\": \"INTERESTED\", \"text\": \" Dès janvier \"}").andExpect(status().isNoContent());
        }
        verify(notifier, times(1)).notify(List.of(recruiter), "CAMPAIGN_REPLY", "Alice Test est partant·e : Un poste Java",
                "/recruiter/campaigns?id=" + campaign);

        call(HttpMethod.GET, SENT, colleague, "RECRUITER", null).andExpect(jsonPath("$[0].recipients").value(2))
                .andExpect(jsonPath("$[0].read").value(2)).andExpect(jsonPath("$[0].interested").value(1)).andExpect(jsonPath("$[0].declined").value(0));
        call(HttpMethod.GET, SENT + "/" + campaign + "/recipients", colleague, "RECRUITER", null)
                .andExpect(jsonPath("$[0].candidate.firstName").value("Alice")).andExpect(jsonPath("$[0].replyText").value("Dès janvier"))
                .andExpect(jsonPath("$[1].candidate.firstName").value("Bilel")).andExpect(jsonPath("$[1].reply").isEmpty());

        call(HttpMethod.PUT, reply, bilel, "CANDIDATE", "{\"reply\": \"DECLINED\"}").andExpect(status().isNotFound());
        call(HttpMethod.GET, SENT, stranger, "RECRUITER", null).andExpect(jsonPath("$", empty()));
        call(HttpMethod.GET, SENT + "/" + campaign + "/recipients", stranger, "RECRUITER", null).andExpect(status().isNotFound());
        call(HttpMethod.GET, SENT, alice, "CANDIDATE", null).andExpect(status().isForbidden());
        call(HttpMethod.GET, RECEIVED, recruiter, "RECRUITER", null).andExpect(status().isForbidden());
    }

    @Test
    void aCandidateHearsFromACompanyOnceAWeek() throws Exception {
        String list = createList("Backend");
        UUID bilel = candidate("Bilel", true);
        add(list, alice, "[\"Java\"]");
        add(list, bilel, "[]");
        send(list, "java");
        recruiter(HttpMethod.POST, SENT, message(list, "Java")).andExpect(status().isConflict());
        recruiter(HttpMethod.POST, SENT, message(list, null)).andExpect(status().isCreated())
                .andExpect(jsonPath("$.skipped").value(1)).andExpect(jsonPath("$.campaign.recipients").value(1));

        campaigns.findAll().forEach(campaign -> {
            campaign.setSentAt(campaign.getSentAt().minus(Duration.ofDays(8)));
            campaigns.save(campaign);
        });
        recruiter(HttpMethod.POST, SENT, message(list, null)).andExpect(jsonPath("$.skipped").value(0));
    }

    @Test
    void refusesAnEmptySelectionAndInvalidRequests() throws Exception {
        String list = createList("Backend");
        recruiter(HttpMethod.POST, SENT, message(list, null)).andExpect(status().isConflict());
        recruiter(HttpMethod.POST, SENT, "{\"subject\": \" \"}").andExpect(status().isBadRequest());
        call(HttpMethod.POST, SENT, stranger, "RECRUITER", message(list, null)).andExpect(status().isNotFound());
        call(HttpMethod.POST, SENT, UUID.randomUUID(), "RECRUITER", message(list, null)).andExpect(status().isForbidden());
        verify(notifier, never()).notify(any(), any(), any(), any());
    }

    @Test
    void messagesAreExportedHiddenOnOptOutAndErasedWithTheAccount() throws Exception {
        String list = createList("Backend");
        add(list, alice, "[]");
        String campaign = send(list, null);
        call(HttpMethod.GET, ME + "/export", alice, "CANDIDATE", null).andExpect(jsonPath("$.companyMessages[0].subject").value("Un poste Java"));
        visible(alice, false);
        recruiter(HttpMethod.GET, SENT + "/" + campaign + "/recipients", null).andExpect(jsonPath("$", hasSize(1)))
                .andExpect(jsonPath("$[0].candidate").isEmpty());
        call(HttpMethod.PUT, RECEIVED + "/" + received(alice) + "/reply", alice, "CANDIDATE", "{\"reply\": \"DECLINED\"}")
                .andExpect(status().isNoContent());
        verify(notifier).notify(any(), eq("CAMPAIGN_REPLY"), eq("Un candidat ne donne pas suite : Un poste Java"), any());
        call(HttpMethod.DELETE, ME + "?confirm=true", alice, "CANDIDATE", null).andExpect(status().isNoContent());
        assertThat(recipients.count()).isZero();
    }
}
