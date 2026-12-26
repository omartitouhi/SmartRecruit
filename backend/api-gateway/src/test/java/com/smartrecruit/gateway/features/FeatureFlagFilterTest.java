package com.smartrecruit.gateway.features;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.mock.web.MockFilterChain;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.attribute.FileTime;
import java.time.Clock;
import java.time.Duration;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

class FeatureFlagFilterTest {

    private static final FeatureSwitches NONE = new FeatureSwitches("", Duration.ofSeconds(10), "secret", Clock.systemUTC());

    @TempDir
    Path dir;

    private FeatureFlagFilter filter(Path file) {
        FeatureFlagProperties props = new FeatureFlagProperties(file == null ? null : file.toString(),
                Map.of("ai-matching", true), Map.of("ai-matching", List.of("/api/v1/ai/matching")));
        return new FeatureFlagFilter(new FeatureFlags(props, NONE), props);
    }

    private MockHttpServletResponse call(FeatureFlagFilter filter, String method, String uri) throws Exception {
        MockHttpServletResponse response = new MockHttpServletResponse();
        MockFilterChain chain = new MockFilterChain();
        filter.doFilter(new MockHttpServletRequest(method, uri), response, chain);
        if (chain.getRequest() != null) {
            response.setHeader("X-Passed", "true");
        }
        return response;
    }

    @Test
    void enabledFlagPassesTheRequestThrough() throws Exception {
        MockHttpServletResponse response = call(filter(null), "POST", "/api/v1/ai/matching/score");
        assertThat(response.getHeader("X-Passed")).isEqualTo("true");
    }

    @Test
    void disabledFlagIsRefusedWith404AndOnlyForItsOwnPaths() throws Exception {
        Path file = dir.resolve("flags.properties");
        Files.writeString(file, "ai-matching=false\n");
        FeatureFlagFilter filter = filter(file);

        MockHttpServletResponse refused = call(filter, "POST", "/api/v1/ai/matching/score");
        assertThat(refused.getStatus()).isEqualTo(404);
        assertThat(refused.getHeader("X-Passed")).isNull();

        assertThat(call(filter, "GET", "/api/v1/ai/matching-other").getHeader("X-Passed")).isEqualTo("true");
    }

    @Test
    void flagFlipsWithoutRestartWhenTheFileChanges() throws Exception {
        Path file = dir.resolve("flags.properties");
        Files.writeString(file, "ai-matching=false\n");
        FeatureFlagFilter filter = filter(file);
        assertThat(call(filter, "POST", "/api/v1/ai/matching/score").getStatus()).isEqualTo(404);

        Files.writeString(file, "ai-matching=true\n");
        Files.setLastModifiedTime(file, FileTime.fromMillis(System.currentTimeMillis() + 5_000));
        assertThat(call(filter, "POST", "/api/v1/ai/matching/score").getHeader("X-Passed")).isEqualTo("true");
    }

    @Test
    void flagsEndpointListsTheCurrentValues() throws Exception {
        Path file = dir.resolve("flags.properties");
        Files.writeString(file, "ai-matching=false\nother=true\n");
        MockHttpServletResponse response = call(filter(file), "GET", "/api/v1/flags");
        assertThat(response.getStatus()).isEqualTo(200);
        assertThat(response.getContentAsString()).isEqualTo("{\"flags\":{\"ai-matching\":false,\"other\":true}}");
    }

    @Test
    void missingFileKeepsTheConfiguredDefaults() throws Exception {
        MockHttpServletResponse response = call(filter(dir.resolve("absent.properties")), "GET", "/api/v1/flags");
        assertThat(response.getContentAsString()).isEqualTo("{\"flags\":{\"ai-matching\":true}}");
    }

    @Test
    void anUnreadableFileKeepsTheLastKnownValues() throws Exception {
        Path file = dir.resolve("flags.properties");
        Files.writeString(file, "ai-matching=false\n");
        FeatureFlagFilter filter = filter(file);
        assertThat(call(filter, "POST", "/api/v1/ai/matching/score").getStatus()).isEqualTo(404);

        // a directory in place of the file: it exists but cannot be read
        Files.delete(file);
        Files.createDirectory(file);
        Files.setLastModifiedTime(file, FileTime.fromMillis(System.currentTimeMillis() + 5_000));
        assertThat(call(filter, "POST", "/api/v1/ai/matching/score").getStatus()).isEqualTo(404);
    }

    @Test
    void aRemovedFileRestoresTheDefaults() throws Exception {
        Path file = dir.resolve("flags.properties");
        Files.writeString(file, "ai-matching=false\n");
        FeatureFlagFilter filter = filter(file);
        assertThat(call(filter, "POST", "/api/v1/ai/matching").getStatus()).isEqualTo(404);

        Files.delete(file);
        assertThat(call(filter, "POST", "/api/v1/ai/matching").getHeader("X-Passed")).isEqualTo("true");
    }

    @Test
    void withoutConfigurationEverythingIsEnabled() throws Exception {
        FeatureFlagProperties empty = new FeatureFlagProperties(" ", null, null);
        FeatureFlagFilter filter = new FeatureFlagFilter(new FeatureFlags(empty, NONE), empty);

        assertThat(call(filter, "POST", "/api/v1/ai/matching/score").getHeader("X-Passed")).isEqualTo("true");
        assertThat(call(filter, "GET", "/api/v1/flags").getContentAsString()).isEqualTo("{\"flags\":{}}");
        assertThat(call(filter, "POST", "/api/v1/flags").getHeader("X-Passed")).isEqualTo("true");
        assertThat(new FeatureFlags(empty, NONE).enabled("anything")).isTrue();
    }
}
