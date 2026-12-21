package com.smartrecruit.gateway.security;

import org.springframework.boot.context.properties.ConfigurationProperties;

import java.util.List;
import java.util.regex.Pattern;

/**
 * @param jwt          secret shared with auth-service to verify access tokens
 * @param internalAuth secret used to sign the identity headers sent to the microservices
 * @param publicPaths  exact paths reachable without a token
 * @param publicReads  patterns of the paths a visitor may read with GET (BE-JOB-08); a token sent along must be valid
 */
@ConfigurationProperties(prefix = "security")
public record GatewaySecurityProperties(Secret jwt, Secret internalAuth, List<String> publicPaths,
                                        List<Pattern> publicReads) {

    public record Secret(String secret) {
    }
}
