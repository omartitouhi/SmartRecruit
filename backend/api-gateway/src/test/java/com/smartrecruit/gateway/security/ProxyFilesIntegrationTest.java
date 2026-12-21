package com.smartrecruit.gateway.security;

import com.sun.net.httpserver.HttpServer;
import io.jsonwebtoken.Jwts;
import io.jsonwebtoken.security.Keys;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.Date;
import java.util.Random;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicReference;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Files through the gateway (BE-USER-02, BE-JOB-23): a multipart upload reaches the service byte for byte,
 * whatever the default multipart limits of Spring Boot (1 MB a file), and an image comes back untouched
 * with its headers.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class ProxyFilesIntegrationTest {

    private static final HttpServer DOWNSTREAM;
    private static final AtomicReference<byte[]> LAST_BODY = new AtomicReference<>();
    private static final AtomicReference<String> LAST_CONTENT_TYPE = new AtomicReference<>();
    private static final byte[] IMAGE = new byte[300_000];

    static {
        new Random(1).nextBytes(IMAGE);
        try {
            DOWNSTREAM = HttpServer.create(new InetSocketAddress("localhost", 0), 0);
        } catch (IOException e) {
            throw new IllegalStateException(e);
        }
        DOWNSTREAM.createContext("/", exchange -> {
            LAST_CONTENT_TYPE.set(exchange.getRequestHeaders().getFirst("Content-Type"));
            LAST_BODY.set(exchange.getRequestBody().readAllBytes());
            exchange.getResponseHeaders().add("Content-Type", "image/webp");
            exchange.getResponseHeaders().add("X-Content-Type-Options", "nosniff");
            exchange.sendResponseHeaders(200, IMAGE.length);
            try (OutputStream out = exchange.getResponseBody()) {
                out.write(IMAGE);
            }
        });
        DOWNSTREAM.start();
    }

    @DynamicPropertySource
    static void jobServiceIsTheDownstream(DynamicPropertyRegistry registry) {
        registry.add("services.job-service.uri", () -> "http://localhost:" + DOWNSTREAM.getAddress().getPort());
    }

    @AfterAll
    static void stopDownstream() {
        DOWNSTREAM.stop(0);
    }

    @LocalServerPort
    private int port;

    @Value("${security.jwt.secret}")
    private String jwtSecret;

    private final HttpClient client = HttpClient.newBuilder().version(HttpClient.Version.HTTP_1_1).build();

    private HttpRequest.Builder request() {
        String token = Jwts.builder().subject(UUID.randomUUID().toString()).claim("role", "RECRUITER")
                .expiration(Date.from(Instant.now().plusSeconds(3600)))
                .signWith(Keys.hmacShaKeyFor(jwtSecret.getBytes(StandardCharsets.UTF_8))).compact();
        return HttpRequest.newBuilder(URI.create("http://localhost:" + port + "/api/v1/jobs/" + UUID.randomUUID() + "/cover?v=1"))
                .header("Authorization", "Bearer " + token);
    }

    @Test
    void aTwoMegabyteMultipartPutReachesTheServiceUnchanged() throws Exception {
        byte[] image = new byte[2 * 1024 * 1024];
        new Random(2).nextBytes(image);
        ByteArrayOutputStream body = new ByteArrayOutputStream();
        body.write("--limite\r\nContent-Disposition: form-data; name=\"file\"; filename=\"c.png\"\r\n\r\n".getBytes(StandardCharsets.UTF_8));
        body.write(image);
        body.write("\r\n--limite--\r\n".getBytes(StandardCharsets.UTF_8));

        HttpResponse<byte[]> response = client.send(request().header("Content-Type", "multipart/form-data; boundary=limite")
                .PUT(HttpRequest.BodyPublishers.ofByteArray(body.toByteArray())).build(), HttpResponse.BodyHandlers.ofByteArray());

        assertThat(response.statusCode()).isEqualTo(200);
        assertThat(LAST_CONTENT_TYPE.get()).startsWith("multipart/form-data").contains("boundary=limite");
        assertThat(LAST_BODY.get()).isEqualTo(body.toByteArray());
    }

    @Test
    void anImageComesBackWithItsHeaders() throws Exception {
        HttpResponse<byte[]> response = client.send(request().GET().build(), HttpResponse.BodyHandlers.ofByteArray());

        assertThat(response.statusCode()).isEqualTo(200);
        assertThat(response.headers().firstValue("Content-Type")).contains("image/webp");
        assertThat(response.headers().firstValue("X-Content-Type-Options")).contains("nosniff");
        assertThat(response.body()).isEqualTo(IMAGE);
    }
}
