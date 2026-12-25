package com.smartrecruit.auth.service;

import com.smartrecruit.auth.security.InternalIdentityVerifier;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;

import java.net.InetSocketAddress;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CopyOnWriteArrayList;

import static org.assertj.core.api.Assertions.assertThat;

/** BE-APP-11 */
@SpringBootTest
class PendingApplicationsClientTest {

    @Autowired
    private InternalIdentityVerifier signer;

    @Test
    void asksApplicationServiceAndSurvivesItsFailures() throws Exception {
        List<String> calls = new CopyOnWriteArrayList<>();
        HttpServer server = HttpServer.create(new InetSocketAddress("localhost", 0), 0);
        server.createContext("/", exchange -> {
            calls.add(exchange.getRequestMethod() + " " + exchange.getRequestURI() + " "
                    + exchange.getRequestHeaders().getFirst(InternalIdentityVerifier.USER_ROLE));
            exchange.sendResponseHeaders(calls.size() == 1 ? 204 : 500, -1);
            exchange.close();
        });
        server.start();
        UUID candidate = UUID.randomUUID();
        PendingApplicationsClient client = new PendingApplicationsClient("http://localhost:" + server.getAddress().getPort(), signer);
        client.submit(candidate);
        client.submit(candidate);
        server.stop(0);
        client.submit(candidate);
        assertThat(calls).hasSize(2).allMatch(("POST /internal/v1/candidates/" + candidate + "/pending-applications/submission SERVICE")::equals);
    }
}
