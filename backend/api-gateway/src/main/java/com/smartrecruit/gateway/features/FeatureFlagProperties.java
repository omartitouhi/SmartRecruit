package com.smartrecruit.gateway.features;

import org.springframework.boot.context.properties.ConfigurationProperties;

import java.util.List;
import java.util.Map;

/**
 * @param file  optional properties file ({@code flag=true|false}), typically a mounted ConfigMap; re-read when it
 *              changes, so a flag flips without redeploying
 * @param flags default value of each flag (a flag absent everywhere is enabled)
 * @param paths request path prefixes each flag guards; the gateway answers 404 while the flag is off
 */
@ConfigurationProperties(prefix = "features")
public record FeatureFlagProperties(String file, Map<String, Boolean> flags, Map<String, List<String>> paths) {

    public FeatureFlagProperties {
        flags = flags == null ? Map.of() : flags;
        paths = paths == null ? Map.of() : paths;
    }
}
