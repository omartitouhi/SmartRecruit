package com.smartrecruit.user.config;

import com.smartrecruit.user.storage.CvCipher;
import com.smartrecruit.user.storage.CvStorage;
import com.smartrecruit.user.storage.EncryptingCvStorage;
import com.smartrecruit.user.storage.FileSystemCvStorage;
import com.smartrecruit.user.storage.S3CvStorage;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

import java.nio.file.Path;

@Configuration
@EnableConfigurationProperties(CvStorageConfig.CvStorageProperties.class)
public class CvStorageConfig {

    /** @param s3 used instead of {@code directory} when it has an endpoint (BE-OPS-17) */
    @ConfigurationProperties(prefix = "cv-storage")
    public record CvStorageProperties(Path directory, String encryptionKey, S3CvStorage.Bucket s3) {
    }

    /** CVs are always encrypted before they are stored (BE-SEC-01); the service fails to start without a valid key. */
    @Bean
    public CvStorage cvStorage(CvStorageProperties properties) {
        S3CvStorage.Bucket s3 = properties.s3();
        CvStorage storage = s3 == null || s3.endpoint() == null || s3.endpoint().isBlank()
                ? new FileSystemCvStorage(properties.directory())
                : new S3CvStorage(s3);
        return new EncryptingCvStorage(storage, new CvCipher(properties.encryptionKey()));
    }
}
