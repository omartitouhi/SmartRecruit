package com.smartrecruit.user.controller;

import com.smartrecruit.user.audit.AuditAction;
import com.smartrecruit.user.audit.AuditEmitter;
import com.smartrecruit.user.model.Company;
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

import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.UUID;

import static com.smartrecruit.user.support.GatewayIdentity.as;
import static org.hamcrest.Matchers.contains;
import static org.hamcrest.Matchers.containsInAnyOrder;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** BE-COMP-05: roles inside a company, and BE-JOB-15: the approval setting reserved to the owners. */
@SpringBootTest
@AutoConfigureMockMvc
class CompanyMembersIntegrationTest {

    @Autowired
    private MockMvc mockMvc;
    @Autowired
    private InternalIdentityVerifier verifier;
    @Autowired
    private CompanyRepository companies;
    @MockitoBean
    private AuditEmitter audit;

    private final UUID company = UUID.randomUUID();
    private final UUID owner = UUID.randomUUID();
    private final UUID member = UUID.randomUUID();

    @BeforeEach
    void setUp() {
        save(Set.of(owner));
    }

    private void save(Set<UUID> owners) {
        companies.deleteAll();
        companies.save(Company.builder().id(company).name("Acme").sector("IT")
                .members(new ArrayList<>(List.of(owner, member))).owners(new HashSet<>(owners)).build());
    }

    private ResultActions changeRole(UUID caller, UUID target, String role) throws Exception {
        return mockMvc.perform(patch("/api/v1/users/companies/{id}/members/{member}", company, target)
                .with(as(verifier, caller, "RECRUITER")).contentType(MediaType.APPLICATION_JSON).content("{\"role\": " + role + "}"));
    }

    private ResultActions remove(UUID caller, UUID target) throws Exception {
        return mockMvc.perform(delete("/api/v1/users/companies/{id}/members/{member}", company, target)
                .with(as(verifier, caller, "RECRUITER")));
    }

    private ResultActions companyAs(UUID account) throws Exception {
        return mockMvc.perform(get("/api/v1/users/companies/me").with(as(verifier, account, "RECRUITER")));
    }

    private ResultActions change(UUID caller, String json) throws Exception {
        return mockMvc.perform(patch("/api/v1/users/companies/" + company).with(as(verifier, caller, "RECRUITER"))
                .contentType(MediaType.APPLICATION_JSON).content(json));
    }

    @Test
    void anOwnerPromotesAMemberWhoCanThenTakeOver() throws Exception {
        changeRole(owner, member, "\"OWNER\"").andExpect(status().isOk())
                .andExpect(jsonPath("$.owners", containsInAnyOrder(owner.toString(), member.toString())));
        verify(audit).emit(owner, AuditAction.COMPANY_MEMBER_ROLE_CHANGED, "ACCOUNT", member);

        changeRole(member, owner, "\"MEMBER\"").andExpect(status().isOk())
                .andExpect(jsonPath("$.owners", contains(member.toString())));
        remove(owner, member).andExpect(status().isForbidden());
    }

    @Test
    void givingTheSameRoleAgainIsNotAudited() throws Exception {
        changeRole(owner, member, "\"MEMBER\"").andExpect(status().isOk())
                .andExpect(jsonPath("$.owners", contains(owner.toString())));
        verify(audit, never()).emit(any(), any(), any(), any());
    }

    @Test
    void theLastOwnerCanNeitherStepDownNorLeave() throws Exception {
        changeRole(owner, owner, "\"MEMBER\"").andExpect(status().isConflict());
        remove(owner, owner).andExpect(status().isConflict());
        companyAs(owner).andExpect(jsonPath("$.owners", contains(owner.toString())))
                .andExpect(jsonPath("$.members.length()").value(2));

        changeRole(owner, member, "\"OWNER\"").andExpect(status().isOk());
        remove(owner, owner).andExpect(status().isNoContent());
        companyAs(owner).andExpect(status().isNotFound());
        companyAs(member).andExpect(jsonPath("$.owners", contains(member.toString())));
    }

    @Test
    void aRemovedMemberLosesTheCompany() throws Exception {
        remove(owner, member).andExpect(status().isNoContent());
        companyAs(member).andExpect(status().isNotFound());
        verify(audit).emit(owner, AuditAction.COMPANY_MEMBER_REMOVED, "ACCOUNT", member);
        remove(owner, member).andExpect(status().isNotFound());
    }

    @Test
    void onlyOwnersOfThisCompanyManageItsMembers() throws Exception {
        changeRole(member, member, "\"OWNER\"").andExpect(status().isForbidden());
        remove(member, owner).andExpect(status().isForbidden());
        UUID outsider = UUID.randomUUID();
        changeRole(outsider, outsider, "\"OWNER\"").andExpect(status().isForbidden());
        changeRole(owner, outsider, "\"OWNER\"").andExpect(status().isNotFound());
        mockMvc.perform(delete("/api/v1/users/companies/{id}/members/{member}", UUID.randomUUID(), member)
                .with(as(verifier, owner, "RECRUITER"))).andExpect(status().isNotFound());
        companyAs(member).andExpect(jsonPath("$.owners", contains(owner.toString())));
    }

    @Test
    void aMissingOrUnknownRoleIsRefused() throws Exception {
        changeRole(owner, member, "null").andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.fieldErrors.role").isNotEmpty());
        changeRole(owner, member, "\"BOSS\"").andExpect(status().isBadRequest());
    }

    /** Companies older than the roles name no owner: everyone is one, until the first change writes them down. */
    @Test
    void everyMemberOfAnOldCompanyIsAnOwnerUntilARoleChanges() throws Exception {
        save(Set.of());
        companyAs(member).andExpect(jsonPath("$.owners.length()").value(2));

        changeRole(member, owner, "\"MEMBER\"").andExpect(status().isOk())
                .andExpect(jsonPath("$.owners", contains(member.toString())));
    }

    @Test
    void onlyAnOwnerDecidesThatOffersNeedAnApproval() throws Exception {
        change(member, "{\"jobApprovalRequired\": true}").andExpect(status().isForbidden());
        change(member, "{\"tagline\": \"Bonjour\"}").andExpect(status().isOk())
                .andExpect(jsonPath("$.jobApprovalRequired").value(false));
        change(owner, "{\"jobApprovalRequired\": true}").andExpect(status().isOk())
                .andExpect(jsonPath("$.jobApprovalRequired").value(true));
    }

    @Test
    void servicesReadTheOwnersOfACompany() throws Exception {
        UUID service = new UUID(0, 0);
        mockMvc.perform(get("/internal/v1/companies/{id}/owners", company).with(as(verifier, service, "SERVICE")))
                .andExpect(status().isOk()).andExpect(jsonPath("$", contains(owner.toString())));
        mockMvc.perform(get("/internal/v1/companies/{id}/owners", UUID.randomUUID()).with(as(verifier, service, "SERVICE")))
                .andExpect(status().isNotFound());
        mockMvc.perform(get("/internal/v1/companies/{id}/owners", company).with(as(verifier, owner, "RECRUITER")))
                .andExpect(status().isForbidden());
    }
}
