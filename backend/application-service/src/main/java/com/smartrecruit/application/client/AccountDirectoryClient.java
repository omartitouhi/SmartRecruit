package com.smartrecruit.application.client;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.smartrecruit.application.security.InternalIdentityVerifier;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;

import java.time.Clock;
import java.time.Duration;
import java.util.Optional;
import java.util.UUID;

/** {@code GET /internal/v1/accounts/{id}} of auth-service: email of a candidate to notify (BE-NOTIF-02). */
@Component
public class AccountDirectoryClient {

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record Account(UUID id, String email, String status) {
    }

    private final RestClient client;

    public AccountDirectoryClient(ServiceEndpointsProperties endpoints, InternalIdentityVerifier signer, Clock clock) {
        this.client = ServiceRestClients.create(endpoints.authServiceUri(), signer, clock, Duration.ofSeconds(5));
    }

    /** @return the email of an active account, empty if unknown or not active; @throws ApiException 503 if auth-service fails */
    public Optional<String> activeEmail(UUID accountId) {
        return ServiceRestClients.find(client, Account.class, "auth-service", "/internal/v1/accounts/{id}", accountId)
                .filter(account -> "ACTIVE".equals(account.status()) && account.email() != null)
                .map(Account::email);
    }
}
