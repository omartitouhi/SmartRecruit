package com.smartrecruit.auth.service;

import jakarta.servlet.http.HttpServletRequest;

/** What a session shows of the device it comes from (BE-AUTH-10). Shown to its owner only, never used to decide anything. */
public record Device(String userAgent, String ip) {

    public static Device of(HttpServletRequest request) {
        String agent = request.getHeader("User-Agent");
        // Set by the reverse proxy; a client can add to it, which would only mislead the client itself.
        String forwarded = request.getHeader("X-Forwarded-For");
        String address = forwarded == null || forwarded.isBlank() ? request.getRemoteAddr() : forwarded.split(",")[0].strip();
        return new Device(agent == null ? null : agent.substring(0, Math.min(agent.length(), 300)), shorten(address));
    }

    /** 41.226.12.7 becomes 41.226.12.x, and an IPv6 address keeps its first three groups. */
    static String shorten(String address) {
        if (address == null) {
            return null;
        }
        if (address.matches("\\d{1,3}(\\.\\d{1,3}){3}")) {
            return address.substring(0, address.lastIndexOf('.')) + ".x";
        }
        if (address.matches("[0-9a-fA-F:.]{2,45}")) {
            String[] groups = address.split(":");
            return String.join(":", java.util.Arrays.copyOf(groups, Math.min(3, groups.length))) + ":…";
        }
        return null;
    }
}
