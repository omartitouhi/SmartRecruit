package com.smartrecruit.job.service;

import com.smartrecruit.job.client.CompanyDirectoryClient.CompanySummary;
import com.smartrecruit.job.dto.JobResponse;
import com.smartrecruit.job.exception.ApiException;
import com.smartrecruit.job.model.Job;
import com.smartrecruit.job.model.JobCover;
import com.smartrecruit.job.repository.JobCoverRepository;
import com.smartrecruit.job.security.AuthenticatedUser;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Instant;
import java.util.Arrays;
import java.util.Optional;
import java.util.UUID;

/**
 * Cover image of an offer (BE-JOB-23): PNG, JPEG or WebP, 2 MB at most, recognised by its first bytes.
 * SVG is refused since it may carry scripts. Like the other fields, it is frozen once the offer is closed.
 */
@Service
@RequiredArgsConstructor
public class JobCoverService {

    private static final byte[] PNG = {(byte) 0x89, 'P', 'N', 'G', '\r', '\n', 0x1A, '\n'};
    private static final byte[] JPEG = {(byte) 0xFF, (byte) 0xD8, (byte) 0xFF};
    private static final byte[] RIFF = "RIFF".getBytes(StandardCharsets.US_ASCII);
    private static final byte[] WEBP = "WEBP".getBytes(StandardCharsets.US_ASCII);

    private final JobService jobService;
    private final JobQueryService queryService;
    private final RecruiterCompanies recruiterCompanies;
    private final JobCoverRepository covers;
    private final TransactionTemplate transaction;
    private final Clock clock;

    /** Stores or replaces the cover; the version changes so that browsers fetch the new image. */
    public JobResponse store(UUID recruiterId, UUID jobId, MultipartFile file) {
        byte[] content = read(file);
        String contentType = contentTypeOf(content).orElseThrow(() -> new ApiException(HttpStatus.BAD_REQUEST,
                "L'image de couverture doit être un fichier PNG, JPEG ou WebP"));
        CompanySummary company = recruiterCompanies.requireMembership(recruiterId);
        return transaction.execute(status -> {
            Job job = jobService.editableJob(jobId, company.id());
            covers.save(new JobCover(jobId, contentType, content));
            Instant now = clock.instant();
            long previous = job.getCoverVersion() == null ? 0 : job.getCoverVersion();
            job.setCoverVersion(Math.max(now.toEpochMilli(), previous + 1));
            job.setUpdatedAt(now);
            jobService.scheduledOfferChanged(job, company, recruiterId);
            return JobResponse.from(job);
        });
    }

    /** Idempotent: nothing happens when the offer has no cover. */
    public void delete(UUID recruiterId, UUID jobId) {
        CompanySummary company = recruiterCompanies.requireMembership(recruiterId);
        transaction.executeWithoutResult(status -> {
            Job job = jobService.editableJob(jobId, company.id());
            if (job.getCoverVersion() != null) {
                covers.deleteById(jobId);
                job.setCoverVersion(null);
                job.setUpdatedAt(clock.instant());
                jobService.scheduledOfferChanged(job, company, recruiterId);
            }
        });
    }

    /** @throws ApiException 404 if the caller may not see the offer or if it has no cover */
    public JobCover get(AuthenticatedUser user, UUID jobId) {
        queryService.requireVisible(user, jobId);
        return covers.findById(jobId)
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "Cette offre n'a pas d'image de couverture"));
    }

    private static byte[] read(MultipartFile file) {
        if (file == null || file.isEmpty()) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "Aucun fichier reçu : envoyez l'image dans le champ 'file'");
        }
        if (file.getSize() > JobCover.MAX_SIZE) {
            throw new ApiException(HttpStatus.CONTENT_TOO_LARGE, "L'image de couverture dépasse la taille maximale de 2 Mo");
        }
        try {
            return file.getBytes();
        } catch (IOException e) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "Le fichier envoyé est illisible");
        }
    }

    static Optional<String> contentTypeOf(byte[] content) {
        if (hasAt(content, 0, PNG)) {
            return Optional.of(MediaType.IMAGE_PNG_VALUE);
        }
        if (hasAt(content, 0, JPEG)) {
            return Optional.of(MediaType.IMAGE_JPEG_VALUE);
        }
        // RIFF <size on 4 bytes> WEBP
        return hasAt(content, 0, RIFF) && hasAt(content, 8, WEBP) ? Optional.of("image/webp") : Optional.empty();
    }

    private static boolean hasAt(byte[] content, int offset, byte[] signature) {
        return content.length >= offset + signature.length
                && Arrays.equals(content, offset, offset + signature.length, signature, 0, signature.length);
    }
}
