package com.smartrecruit.user.storage;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class FileSystemCvStorageTest {

    @TempDir
    private Path directory;

    @Test
    void aKeyCannotLeaveTheDirectory() throws IOException {
        Path secret = Files.writeString(directory.resolve("secret.cv"), "x");
        CvStorage storage = new FileSystemCvStorage(directory.resolve("cvs"));
        assertThatThrownBy(() -> storage.load("../secret")).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> storage.delete("../secret")).isInstanceOf(IllegalArgumentException.class);
        assertThat(secret).exists();
    }

    @Test
    void deletingAMissingFileDoesNothing() {
        CvStorage storage = new FileSystemCvStorage(directory);
        String key = storage.store(new byte[]{1});
        storage.delete(key);
        storage.delete(key);
        assertThatThrownBy(() -> storage.load(key)).isInstanceOf(CvNotFoundException.class);
    }

    /** A disk failure is not reported as a missing CV. */
    @Test
    void diskFailuresAreNotHidden() throws IOException {
        Path file = Files.writeString(directory.resolve("file"), "x");
        assertThatThrownBy(() -> new FileSystemCvStorage(file).store(new byte[]{1})).isInstanceOf(UncheckedIOException.class);

        String key = UUID.randomUUID().toString();
        Files.createDirectories(directory.resolve(key + ".cv").resolve("not-empty"));
        CvStorage storage = new FileSystemCvStorage(directory);
        assertThatThrownBy(() -> storage.load(key)).isInstanceOf(UncheckedIOException.class);
        assertThatThrownBy(() -> storage.delete(key)).isInstanceOf(UncheckedIOException.class);
    }
}
