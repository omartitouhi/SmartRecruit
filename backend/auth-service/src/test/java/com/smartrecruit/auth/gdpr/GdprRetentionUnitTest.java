package com.smartrecruit.auth.gdpr;

import com.smartrecruit.auth.mail.EmailTemplates;
import com.smartrecruit.auth.security.InternalIdentityVerifier;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.Test;
import org.springframework.web.client.RestClientException;

import java.net.InetSocketAddress;
import java.time.Clock;
import java.time.Duration;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicReference;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;

/** BE-SEC-06 — configuration defaults, scheduler, warning email and the call to user-service. */
class GdprRetentionUnitTest {

    @Test
    void defaultsApplyWhenNothingIsConfigured() {
        GdprRetentionProperties properties = new GdprRetentionProperties(true, 0, " ", null, null);

        assertThat(properties.retentionMonths()).isEqualTo(24);
        assertThat(properties.warningMonths()).isEqualTo(23);
        assertThat(properties.purgeCron()).isEqualTo("0 30 3 * * *");
        assertThat(properties.notice()).isEqualTo(Duration.ofDays(30));
        assertThat(properties.userServiceUri()).isEqualTo("http://localhost:8082");
    }

    @Test
    void retentionShorterThanTwoMonthsIsRejected() {
        assertThatThrownBy(() -> new GdprRetentionProperties(true, 1, null, null, null))
                .isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    void schedulerRunsThePurge() {
        InactiveAccountPurgeService service = mock(InactiveAccountPurgeService.class);

        new InactiveAccountPurgeScheduler(service).purgeInactiveAccounts();

        verify(service).run();
    }

    @Test
    void warningEmailTellsWhenAndHowToKeepTheAccount() {
        String body = EmailTemplates.inactivityWarningBody("http://localhost:5173/login", 23, 30);

        assertThat(EmailTemplates.inactivityWarningSubject()).contains("30 jours");
        assertThat(body).contains("23 mois").contains("30 jours").contains("http://localhost:5173/login");
    }

    @Test
    void clientCallsTheInactivityPurgeOfUserServiceWithASignedServiceIdentity() throws Exception {
        HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        AtomicReference<String> call = new AtomicReference<>();
        UUID failing = UUID.randomUUID();
        server.createContext("/", exchange -> {
            call.set(exchange.getRequestMethod() + " " + exchange.getRequestURI().getPath() + " "
                    + exchange.getRequestHeaders().getFirst(InternalIdentityVerifier.USER_ROLE));
            int code = exchange.getRequestURI().getPath().contains(failing.toString()) ? 503 : 204;
            exchange.sendResponseHeaders(code, -1);
            exchange.close();
        });
        server.start();
        try {
            String uri = "http://127.0.0.1:" + server.getAddress().getPort();
            InactiveCandidatePurgeClient client = new InactiveCandidatePurgeClient(
                    new GdprRetentionProperties(true, 24, null, null, uri),
                    new InternalIdentityVerifier("secret", Clock.systemUTC()));
            UUID id = UUID.randomUUID();

            client.purge(id);

            assertThat(call.get()).isEqualTo("POST /internal/v1/candidates/" + id + "/inactivity-purge SERVICE");
            assertThatThrownBy(() -> client.purge(failing)).isInstanceOf(RestClientException.class);
        } finally {
            server.stop(0);
        }
    }
}
