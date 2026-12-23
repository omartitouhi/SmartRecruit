package com.smartrecruit.user.storage;

import software.amazon.awssdk.auth.credentials.AwsBasicCredentials;
import software.amazon.awssdk.auth.credentials.StaticCredentialsProvider;
import software.amazon.awssdk.core.checksums.RequestChecksumCalculation;
import software.amazon.awssdk.core.checksums.ResponseChecksumValidation;
import software.amazon.awssdk.core.exception.SdkException;
import software.amazon.awssdk.core.sync.RequestBody;
import software.amazon.awssdk.http.urlconnection.UrlConnectionHttpClient;
import software.amazon.awssdk.regions.Region;
import software.amazon.awssdk.services.s3.S3Client;
import software.amazon.awssdk.services.s3.model.BucketAlreadyExistsException;
import software.amazon.awssdk.services.s3.model.BucketAlreadyOwnedByYouException;
import software.amazon.awssdk.services.s3.model.NoSuchBucketException;
import software.amazon.awssdk.services.s3.model.NoSuchKeyException;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.net.URI;
import java.time.Duration;
import java.util.UUID;
import java.util.function.Supplier;

/**
 * Stores each CV as {@code <uuid>.cv} in a private S3 bucket shared by every replica of the service (BE-OPS-17). The
 * names are those of {@link FileSystemCvStorage}, so that its files can be copied as they are. The bucket is created on
 * the first upload if it is missing.
 */
public class S3CvStorage implements CvStorage {

    public record Bucket(String endpoint, String region, String bucket, String accessKey, String secretKey) {
    }

    private final S3Client client;
    private final String bucket;

    public S3CvStorage(Bucket settings) {
        this.bucket = settings.bucket();
        this.client = S3Client.builder()
                .endpointOverride(URI.create(settings.endpoint()))
                .region(Region.of(settings.region()))
                .credentialsProvider(StaticCredentialsProvider.create(
                        AwsBasicCredentials.create(settings.accessKey(), settings.secretKey())))
                // Bucket in the path, body sent as it is, no optional checksum: understood by every S3-compatible server.
                .serviceConfiguration(c -> c.pathStyleAccessEnabled(true).chunkedEncodingEnabled(false))
                .requestChecksumCalculation(RequestChecksumCalculation.WHEN_REQUIRED)
                .responseChecksumValidation(ResponseChecksumValidation.WHEN_REQUIRED)
                .httpClientBuilder(UrlConnectionHttpClient.builder()
                        .connectionTimeout(Duration.ofSeconds(3)).socketTimeout(Duration.ofSeconds(15)))
                .overrideConfiguration(c -> c.apiCallTimeout(Duration.ofSeconds(30)))
                .build();
    }

    @Override
    public String store(byte[] content) {
        String key = UUID.randomUUID().toString();
        call("Impossible d'enregistrer le CV", () -> {
            try {
                return put(key, content);
            } catch (NoSuchBucketException e) {
                createBucket();
                return put(key, content);
            }
        });
        return key;
    }

    @Override
    public byte[] load(String key) {
        String name = nameOf(key);
        return call("Impossible de lire le CV", () -> {
            try {
                return client.getObjectAsBytes(r -> r.bucket(bucket).key(name)).asByteArray();
            } catch (NoSuchKeyException | NoSuchBucketException e) {
                throw new CvNotFoundException(key);
            }
        });
    }

    @Override
    public void delete(String key) {
        String name = nameOf(key);
        call("Impossible de supprimer le CV", () -> {
            try {
                return client.deleteObject(r -> r.bucket(bucket).key(name));
            } catch (NoSuchKeyException | NoSuchBucketException e) {
                return null;
            }
        });
    }

    private Object put(String key, byte[] content) {
        return client.putObject(r -> r.bucket(bucket).key(nameOf(key)), RequestBody.fromBytes(content));
    }

    private void createBucket() {
        try {
            client.createBucket(r -> r.bucket(bucket));
        } catch (BucketAlreadyOwnedByYouException | BucketAlreadyExistsException e) {
            // another replica was faster
        }
    }

    private static String nameOf(String key) {
        return UUID.fromString(key) + ".cv";
    }

    /** Failures look like those of a disk: the callers do not know where the CVs are. */
    private static <T> T call(String failure, Supplier<T> request) {
        try {
            return request.get();
        } catch (SdkException e) {
            throw new UncheckedIOException(failure, new IOException(e));
        }
    }
}
