package com.smartrecruit.user.controller;

import com.jayway.jsonpath.JsonPath;
import com.smartrecruit.user.audit.AuditAction;
import com.smartrecruit.user.audit.AuditEmitter;
import com.smartrecruit.user.model.ApiKey;
import com.smartrecruit.user.model.Company;
import com.smartrecruit.user.repository.ApiKeyRepository;
import com.smartrecruit.user.repository.CompanyRepository;
import com.smartrecruit.user.security.InternalIdentityVerifier;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.HexFormat;
import java.util.List;
import java.util.Set;
import java.util.UUID;

import static com.smartrecruit.user.support.GatewayIdentity.as;
import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.empty;
import static org.hamcrest.Matchers.hasSize;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** BE-SUB-01 (plan) and BE-API-01 (keys of the public API). */
@SpringBootTest
@AutoConfigureMockMvc
class SubscriptionIntegrationTest {

    @Autowired
    private MockMvc mockMvc;
    @Autowired
    private InternalIdentityVerifier verifier;
    @Autowired
    private CompanyRepository companies;
    @Autowired
    private ApiKeyRepository keys;
    @MockitoBean
    private AuditEmitter audit;

    private final UUID owner = UUID.randomUUID();
    private final UUID member = UUID.randomUUID();
    private final UUID otherOwner = UUID.randomUUID();
    private UUID company;
    private UUID otherCompany;

    @BeforeEach
    void setUp() {
        keys.deleteAll();
        companies.deleteAll();
        company = save(owner, member);
        otherCompany = save(otherOwner);
    }

    private UUID save(UUID first, UUID... others) {
        List<UUID> members = new ArrayList<>(List.of(others));
        members.add(first);
        return companies.save(Company.builder().id(UUID.randomUUID()).name("Acme").sector("IT").members(members)
                .owners(new HashSet<>(Set.of(first))).build()).getId();
    }

    private ResultActions plan(UUID caller, UUID target, String plan) throws Exception {
        return mockMvc.perform(put("/api/v1/users/companies/{id}/plan", target).with(as(verifier, caller, "RECRUITER"))
                .contentType(MediaType.APPLICATION_JSON).content("{\"plan\": " + plan + "}"));
    }

    private ResultActions create(UUID caller, String name) throws Exception {
        return mockMvc.perform(post("/api/v1/users/companies/{id}/api-keys", company).with(as(verifier, caller, "RECRUITER"))
                .contentType(MediaType.APPLICATION_JSON).content("{\"name\": \"" + name + "\"}"));
    }

    private ResultActions list(UUID caller) throws Exception {
        return mockMvc.perform(get("/api/v1/users/companies/{id}/api-keys", company).with(as(verifier, caller, "RECRUITER")));
    }

    private ResultActions revoke(UUID caller, UUID target, String key) throws Exception {
        return mockMvc.perform(delete("/api/v1/users/companies/{id}/api-keys/{key}", target, key)
                .with(as(verifier, caller, "RECRUITER")));
    }

    private static String read(ResultActions answer, String path) throws Exception {
        return JsonPath.read(answer.andReturn().getResponse().getContentAsString(), path);
    }

    /** As the api-gateway computes it. */
    private static String sha256(String key) throws Exception {
        return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(key.getBytes(StandardCharsets.UTF_8)));
    }

    private ResultActions ownerOf(String hash) throws Exception {
        return mockMvc.perform(get("/internal/v1/api-keys/{hash}", hash).with(as(verifier, new UUID(0, 0), "SERVICE")));
    }

    private ApiKey onlyKey() {
        return keys.findAll().getFirst();
    }

    @Test
    void anOwnerChangesThePlanOnce() throws Exception {
        plan(owner, company, "\"PREMIUM\"").andExpect(status().isOk()).andExpect(jsonPath("$.plan").value("PREMIUM"))
                .andExpect(jsonPath("$.planSince").isNotEmpty());
        Instant since = companies.findById(company).orElseThrow().getPlanSince();

        plan(owner, company, "\"PREMIUM\"").andExpect(status().isOk());
        assertThat(companies.findById(company).orElseThrow().getPlanSince()).isEqualTo(since);
        verify(audit, times(1)).emit(owner, AuditAction.COMPANY_PLAN_CHANGED, "COMPANY", company);

        plan(owner, company, "\"FREE\"").andExpect(jsonPath("$.plan").value("FREE"));
    }

    @Test
    void anUnknownPlanIsRefused() throws Exception {
        plan(owner, company, "\"GOLD\"").andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.fieldErrors.plan").isNotEmpty());
        plan(owner, company, "null").andExpect(status().isBadRequest());
    }

    @Test
    void membersAndOtherCompaniesHaveNoAccess() throws Exception {
        String key = read(create(owner, "ERP").andExpect(status().isCreated()), "$.id");
        for (UUID caller : List.of(member, otherOwner)) {
            plan(caller, company, "\"PREMIUM\"").andExpect(status().isForbidden());
            create(caller, "x").andExpect(status().isForbidden());
            list(caller).andExpect(status().isForbidden());
            revoke(caller, company, key).andExpect(status().isForbidden());
        }
        plan(owner, UUID.randomUUID(), "\"PREMIUM\"").andExpect(status().isNotFound());
        // The key of a company is not reachable through another one.
        revoke(otherOwner, otherCompany, key).andExpect(status().isNotFound());
        list(owner).andExpect(jsonPath("$", hasSize(1)));
    }

    @Test
    void theKeyIsShownOnceAndOnlyItsHashIsStored() throws Exception {
        ResultActions created = create(owner, " ERP ").andExpect(status().isCreated())
                .andExpect(jsonPath("$.name").value("ERP"));
        String raw = read(created, "$.key");
        assertThat(raw).startsWith(read(created, "$.prefix")).hasSizeGreaterThan(40);

        list(owner).andExpect(jsonPath("$[0].name").value("ERP")).andExpect(jsonPath("$[0].key").isEmpty());
        assertThat(onlyKey().getKeyHash()).isEqualTo(sha256(raw));
        verify(audit).emit(owner, AuditAction.API_KEY_CREATED, "COMPANY", company);

        create(owner, " ").andExpect(status().isBadRequest());
    }

    @Test
    void aRevokedKeyStopsWorking() throws Exception {
        ResultActions created = create(owner, "ERP");
        String hash = sha256(read(created, "$.key"));
        String id = read(created, "$.id");
        ownerOf(hash).andExpect(status().isOk()).andExpect(jsonPath("$.companyId").value(company.toString()));

        revoke(owner, company, id).andExpect(status().isNoContent());
        ownerOf(hash).andExpect(status().isNotFound());
        list(owner).andExpect(jsonPath("$", empty()));
        revoke(owner, company, id).andExpect(status().isNotFound());
        verify(audit, times(1)).emit(owner, AuditAction.API_KEY_REVOKED, "COMPANY", company);
        ownerOf("0".repeat(64)).andExpect(status().isNotFound());
    }

    @Test
    void theLastUseIsWrittenAtMostOnceAMinute() throws Exception {
        String hash = sha256(read(create(owner, "ERP"), "$.key"));
        assertThat(onlyKey().getLastUsedAt()).isNull();
        ownerOf(hash);
        Instant first = onlyKey().getLastUsedAt();
        assertThat(first).isNotNull();
        ownerOf(hash);
        assertThat(onlyKey().getLastUsedAt()).isEqualTo(first);

        ApiKey key = onlyKey();
        key.setLastUsedAt(first.minus(1, ChronoUnit.HOURS));
        keys.save(key);
        ownerOf(hash);
        assertThat(onlyKey().getLastUsedAt()).isAfterOrEqualTo(first);
    }

    @Test
    void tenActiveKeysAtMostRevokedOnesNotCounted() throws Exception {
        String id = read(create(owner, "k0"), "$.id");
        for (int i = 1; i < 10; i++) {
            create(owner, "k" + i).andExpect(status().isCreated());
        }
        create(owner, "k10").andExpect(status().isConflict());
        revoke(owner, company, id).andExpect(status().isNoContent());
        create(owner, "k10").andExpect(status().isCreated());
    }

    @Test
    void onlyServicesResolveAKey() throws Exception {
        mockMvc.perform(get("/internal/v1/api-keys/abc").with(as(verifier, owner, "RECRUITER"))).andExpect(status().isForbidden());
        mockMvc.perform(get("/internal/v1/api-keys/abc")).andExpect(status().isUnauthorized());
    }
}
