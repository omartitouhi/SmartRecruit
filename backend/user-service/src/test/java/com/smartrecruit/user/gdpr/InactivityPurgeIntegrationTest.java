package com.smartrecruit.user.gdpr;

import com.smartrecruit.user.audit.AuditAction;
import com.smartrecruit.user.audit.AuditEmitter;
import com.smartrecruit.user.model.CandidateProfile;
import com.smartrecruit.user.model.RecruiterProfile;
import com.smartrecruit.user.repository.CandidateProfileRepository;
import com.smartrecruit.user.repository.DeletedCandidateRepository;
import com.smartrecruit.user.repository.RecruiterProfileRepository;
import com.smartrecruit.user.security.InternalIdentityVerifier;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;

import java.util.UUID;

import static com.smartrecruit.user.support.GatewayIdentity.as;
import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * BE-SEC-06 — POST /internal/v1/candidates/{id}/inactivity-purge, called by auth-service: same erasure as the
 * right to be forgotten, audited ACCOUNT_PURGED_INACTIVE with the SYSTEM actor.
 */
@SpringBootTest
@AutoConfigureMockMvc
class InactivityPurgeIntegrationTest {

    private static final UUID SERVICE_ID = new UUID(0, 0);

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private InternalIdentityVerifier verifier;

    @Autowired
    private CandidateProfileRepository profileRepository;

    @Autowired
    private RecruiterProfileRepository recruiterProfileRepository;

    @Autowired
    private DeletedCandidateRepository deletedCandidateRepository;

    @MockitoBean
    private AuditEmitter auditEmitter;

    private ResultActions purge(UUID id, String role) throws Exception {
        return mockMvc.perform(post("/internal/v1/candidates/{id}/inactivity-purge", id).with(as(verifier, SERVICE_ID, role)));
    }

    @Test
    void inactiveCandidateIsErasedLikeARightToBeForgottenRequestAndAuditedOnce() throws Exception {
        UUID id = profileRepository.save(CandidateProfile.builder().id(UUID.randomUUID())
                .firstName("Alice").lastName("Martin").email("alice@example.com").build()).getId();

        purge(id, "SERVICE").andExpect(status().isNoContent());
        purge(id, "SERVICE").andExpect(status().isNoContent());

        assertThat(profileRepository.findById(id)).isEmpty();
        assertThat(deletedCandidateRepository.findById(id)).hasValueSatisfying(deletion ->
                assertThat(deletion.getEraseDeadline()).isNotNull());
        verify(auditEmitter, times(1)).emit(AuditEmitter.SYSTEM_ACTOR, AuditAction.ACCOUNT_PURGED_INACTIVE, id);
    }

    @Test
    void recruitersAreNeverPurged() throws Exception {
        UUID id = recruiterProfileRepository.save(RecruiterProfile.builder().id(UUID.randomUUID())
                .firstName("Bob").lastName("Durand").build()).getId();

        purge(id, "SERVICE").andExpect(status().isConflict());

        assertThat(recruiterProfileRepository.findById(id)).isPresent();
        assertThat(deletedCandidateRepository.existsById(id)).isFalse();
        verify(auditEmitter, never()).emit(any(), any(), any());
    }

    @Test
    void onlyBackendServicesCanPurge() throws Exception {
        UUID id = UUID.randomUUID();

        purge(id, "ADMIN").andExpect(status().isForbidden());
        purge(id, "CANDIDATE").andExpect(status().isForbidden());

        assertThat(deletedCandidateRepository.existsById(id)).isFalse();
    }
}
