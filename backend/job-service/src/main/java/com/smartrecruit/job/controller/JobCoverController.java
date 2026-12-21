package com.smartrecruit.job.controller;

import com.smartrecruit.job.dto.JobResponse;
import com.smartrecruit.job.model.JobCover;
import com.smartrecruit.job.security.AuthenticatedUser;
import com.smartrecruit.job.service.JobCoverService;
import lombok.RequiredArgsConstructor;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

import java.time.Duration;
import java.util.UUID;

/** Cover image of an offer (BE-JOB-23); its URL is the read-only {@code coverUrl} of the offer. */
@RestController
@RequestMapping("/api/v1/jobs/{id}/cover")
@RequiredArgsConstructor
public class JobCoverController {

    private final JobCoverService coverService;

    /** PNG, JPEG or WebP of 2 MB at most in the part {@code file}, by a member of the offer's company. */
    @PutMapping(consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    @PreAuthorize("hasRole('RECRUITER')")
    public JobResponse store(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id,
                             @RequestParam(name = "file", required = false) MultipartFile file) {
        return coverService.store(user.id(), id, file);
    }

    @DeleteMapping
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @PreAuthorize("hasRole('RECRUITER')")
    public void delete(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id) {
        coverService.delete(user.id(), id);
    }

    /**
     * Same visibility as the offer itself. The URL carries a version, so the browser may keep the image,
     * for this user only ({@code Vary: Authorization}).
     */
    @GetMapping
    public ResponseEntity<byte[]> get(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id) {
        JobCover cover = coverService.get(AuthenticatedUser.orVisitor(user), id);
        return ResponseEntity.ok()
                .contentType(MediaType.parseMediaType(cover.getContentType()))
                .cacheControl(CacheControl.maxAge(Duration.ofDays(1)).cachePrivate())
                .varyBy(HttpHeaders.AUTHORIZATION)
                .header("X-Content-Type-Options", "nosniff")
                .body(cover.getContent());
    }
}
