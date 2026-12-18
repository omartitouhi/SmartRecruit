package com.smartrecruit.application.calendar;

import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;

import java.io.IOException;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.function.BooleanSupplier;
import java.util.stream.Collectors;

/**
 * WireMock-style stub of the Google (token, revoke, Calendar v3) and Microsoft (token, Graph) endpoints, served under
 * {@code /google/...} and {@code /ms/...} by one JDK HTTP server. Records the Authorization header of every call.
 */
final class ProviderStub {

    record Call(String method, String path, String body, String authorization) {

        Map<String, String> form() {
            return Arrays.stream(body.split("&")).filter(pair -> pair.contains("="))
                    .collect(Collectors.toMap(pair -> decode(pair.substring(0, pair.indexOf('='))),
                            pair -> decode(pair.substring(pair.indexOf('=') + 1)), (a, b) -> b, LinkedHashMap::new));
        }

        private static String decode(String value) {
            return URLDecoder.decode(value, StandardCharsets.UTF_8);
        }
    }

    private record Response(int status, String body) {
    }

    private static final HttpServer SERVER;
    private static final Map<String, Response> ROUTES = new ConcurrentHashMap<>();
    private static final List<Call> CALLS = new CopyOnWriteArrayList<>();

    static {
        try {
            SERVER = HttpServer.create(new InetSocketAddress("localhost", 0), 0);
        } catch (IOException e) {
            throw new IllegalStateException(e);
        }
        SERVER.createContext("/", ProviderStub::handle);
        SERVER.start();
    }

    private ProviderStub() {
    }

    private static void handle(HttpExchange exchange) throws IOException {
        String method = exchange.getRequestMethod();
        String path = exchange.getRequestURI().getPath();
        CALLS.add(new Call(method, path, new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8),
                exchange.getRequestHeaders().getFirst("Authorization")));
        Response response = ROUTES.getOrDefault(method + " " + path, new Response(404, ""));
        byte[] payload = response.body().getBytes(StandardCharsets.UTF_8);
        exchange.getResponseHeaders().add("Content-Type", "application/json");
        exchange.sendResponseHeaders(response.status(), payload.length == 0 ? -1 : payload.length);
        if (payload.length > 0) {
            try (OutputStream out = exchange.getResponseBody()) {
                out.write(payload);
            }
        }
        exchange.close();
    }

    static String uri() {
        return "http://localhost:" + SERVER.getAddress().getPort();
    }

    static void reset() {
        ROUTES.clear();
        CALLS.clear();
    }

    static void on(String route, int status, String body) {
        ROUTES.put(route, new Response(status, body));
    }

    static List<Call> calls(String route) {
        return CALLS.stream().filter(call -> (call.method() + " " + call.path()).equals(route)).toList();
    }

    /** Waits up to 5 s for a background synchronisation. */
    static void await(BooleanSupplier condition) {
        long deadline = System.currentTimeMillis() + 5000;
        while (!condition.getAsBoolean()) {
            if (System.currentTimeMillis() > deadline) {
                throw new AssertionError("condition not met within 5 s");
            }
            try {
                Thread.sleep(20);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                throw new AssertionError(e);
            }
        }
    }
}
