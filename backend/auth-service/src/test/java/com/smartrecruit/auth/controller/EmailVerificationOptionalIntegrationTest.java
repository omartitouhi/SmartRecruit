package com.smartrecruit.auth.controller;

import com.smartrecruit.auth.repository.AccountRepository;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * BE-AUTH-08 with {@code EMAIL_VERIFICATION_REQUIRED=false}: accounts start verified, no link is sent.
 */
@SpringBootTest(properties = "auth.email-verification.required=false")
@AutoConfigureMockMvc
class EmailVerificationOptionalIntegrationTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private AccountRepository accountRepository;

    @Test
    void accountIsVerifiedRightAway() throws Exception {
        accountRepository.deleteAll();
        mockMvc.perform(post("/api/v1/auth/register").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"email\": \"dan@example.com\", \"password\": \"Secret123!\", \"role\": \"RECRUITER\"}"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.emailVerified").value(true));

        assertThat(accountRepository.findByEmail("dan@example.com").orElseThrow().isEmailVerified()).isTrue();
    }
}
