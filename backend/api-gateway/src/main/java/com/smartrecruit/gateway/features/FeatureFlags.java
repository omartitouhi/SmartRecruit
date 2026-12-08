package com.smartrecruit.gateway.features;

import org.springframework.stereotype.Component;

import java.io.IOException;
import java.io.Reader;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Map;
import java.util.Properties;
import java.util.TreeMap;

/** Current value of every flag: configured defaults overlaid with the optional, hot-reloaded override file. */
@Component
public class FeatureFlags {

    private final FeatureFlagProperties properties;
    private final Path file;
    private volatile long loadedAt = Long.MIN_VALUE;
    private volatile Map<String, Boolean> overrides = Map.of();

    public FeatureFlags(FeatureFlagProperties properties) {
        this.properties = properties;
        this.file = properties.file() == null || properties.file().isBlank() ? null : Path.of(properties.file());
    }

    public boolean enabled(String flag) {
        return all().getOrDefault(flag, true);
    }

    public Map<String, Boolean> all() {
        reloadIfChanged();
        Map<String, Boolean> merged = new TreeMap<>(properties.flags());
        merged.putAll(overrides);
        return merged;
    }

    private synchronized void reloadIfChanged() {
        if (file == null) {
            return;
        }
        long modified;
        try {
            modified = Files.exists(file) ? Files.getLastModifiedTime(file).toMillis() : -1;
        } catch (IOException e) {
            return; // keep the last known values rather than flip flags on a transient read error
        }
        if (modified == loadedAt) {
            return;
        }
        Map<String, Boolean> loaded = new TreeMap<>();
        if (modified >= 0) {
            Properties props = new Properties();
            try (Reader reader = Files.newBufferedReader(file)) {
                props.load(reader);
            } catch (IOException e) {
                return;
            }
            props.forEach((k, v) -> loaded.put(k.toString().trim(), Boolean.parseBoolean(v.toString().trim())));
        }
        overrides = loaded;
        loadedAt = modified;
    }
}
