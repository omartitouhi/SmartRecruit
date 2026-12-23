package com.smartrecruit.user.storage;

import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** Against a tiny S3 server; the real one is exercised by backend/e2e. */
class S3CvStorageTest {

    private final Map<String, byte[]> objects = new ConcurrentHashMap<>();
    private final Set<String> buckets = ConcurrentHashMap.newKeySet();
    private HttpServer server;
    private String createAnswer;
    private volatile boolean broken;

    @BeforeEach
    void start() throws IOException {
        server = HttpServer.create(new InetSocketAddress(InetAddress.getLoopbackAddress(), 0), 0);
        server.createContext("/", this::answer);
        server.start();
    }

    @AfterEach
    void stop() {
        server.stop(0);
    }

    private void answer(HttpExchange exchange) throws IOException {
        byte[] sent = exchange.getRequestBody().readAllBytes();
        String[] path = exchange.getRequestURI().getPath().split("/", 3);
        boolean onBucket = path.length < 3 || path[2].isEmpty();
        String object = exchange.getRequestURI().getPath();
        String authorization = exchange.getRequestHeaders().getFirst("Authorization");
        if (broken || authorization == null || !authorization.contains("Credential=cv-key/")) {
            reply(exchange, 403, "AccessDenied");
        } else if (onBucket) {
            buckets.add(path[1]);
            reply(exchange, createAnswer == null ? 200 : 409, createAnswer);
        } else if (!buckets.contains(path[1])) {
            reply(exchange, 404, "NoSuchBucket");
        } else if ("PUT".equals(exchange.getRequestMethod())) {
            objects.put(object, sent);
            reply(exchange, 200, null);
        } else if ("DELETE".equals(exchange.getRequestMethod())) {
            objects.remove(object);
            reply(exchange, 204, null);
        } else if (objects.containsKey(object)) {
            exchange.sendResponseHeaders(200, objects.get(object).length);
            exchange.getResponseBody().write(objects.get(object));
            exchange.close();
        } else {
            reply(exchange, 404, "NoSuchKey");
        }
    }

    private static void reply(HttpExchange exchange, int status, String error) throws IOException {
        if (error == null) {
            exchange.sendResponseHeaders(status, -1);
        } else {
            byte[] body = "<Error><Code>%s</Code><Message>x</Message></Error>".formatted(error).getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().add("Content-Type", "application/xml");
            exchange.sendResponseHeaders(status, body.length);
            exchange.getResponseBody().write(body);
        }
        exchange.close();
    }

    private S3CvStorage storage() {
        return new S3CvStorage(new S3CvStorage.Bucket("http://127.0.0.1:" + server.getAddress().getPort(), "us-east-1", "cvs",
                "cv-key", "cv-secret"));
    }

    @Test
    void theBucketIsCreatedOnTheFirstUploadAndSharedByTheReplicas() {
        byte[] content = {1, 2, 3};
        String key = storage().store(content);

        assertThat(objects).containsOnlyKeys("/cvs/" + key + ".cv");
        assertThat(objects.get("/cvs/" + key + ".cv")).isEqualTo(content);
        assertThat(storage().load(key)).isEqualTo(content);
        storage().delete(key);
        storage().delete(key);
        assertThatThrownBy(() -> storage().load(key)).isInstanceOf(CvNotFoundException.class);
    }

    @Test
    void anotherReplicaMayHaveCreatedTheBucket() {
        createAnswer = "BucketAlreadyOwnedByYou";
        assertThat(storage().store(new byte[]{1})).isNotBlank();
    }

    @Test
    void beforeTheFirstUploadThereIsNothingToReadNorDelete() {
        String key = UUID.randomUUID().toString();
        assertThatThrownBy(() -> storage().load(key)).isInstanceOf(CvNotFoundException.class);
        storage().delete(key);
    }

    @Test
    void aKeyCannotNameAnotherObject() {
        assertThatThrownBy(() -> storage().load("../autre")).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> storage().delete("../autre")).isInstanceOf(IllegalArgumentException.class);
    }

    /** A failure of the storage is not reported as a missing CV. */
    @Test
    void failuresAreNotHidden() {
        broken = true;
        String key = UUID.randomUUID().toString();
        assertThatThrownBy(() -> storage().store(new byte[]{1})).isInstanceOf(UncheckedIOException.class);
        assertThatThrownBy(() -> storage().load(key)).isInstanceOf(UncheckedIOException.class);
        assertThatThrownBy(() -> storage().delete(key)).isInstanceOf(UncheckedIOException.class);
    }
}
