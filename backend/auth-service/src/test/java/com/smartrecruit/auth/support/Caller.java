package com.smartrecruit.auth.support;

import com.smartrecruit.auth.security.InternalIdentityVerifier;
import io.jsonwebtoken.Claims;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

import java.time.Instant;

/** Adds what the api-gateway forwards for a signed-in caller: the signed identity and the original access token. */
public record Caller(InternalIdentityVerifier verifier, Claims claims, String accessToken) {

    public MockHttpServletRequestBuilder on(MockHttpServletRequestBuilder request, Instant now) {
        String id = claims.getSubject();
        String role = claims.get("role", String.class);
        long timestamp = now.getEpochSecond();
        return request
                .header("Authorization", "Bearer " + accessToken)
                .header(InternalIdentityVerifier.USER_ID, id)
                .header(InternalIdentityVerifier.USER_ROLE, role)
                .header(InternalIdentityVerifier.TIMESTAMP, Long.toString(timestamp))
                .header(InternalIdentityVerifier.SIGNATURE, verifier.sign(id, role, timestamp));
    }
}
