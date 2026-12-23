package com.smartrecruit.user.controller;

import com.smartrecruit.user.dto.CandidateProfileResponse;
import com.smartrecruit.user.security.AuthenticatedUser;
import com.smartrecruit.user.service.AnonymousHiringGuard;
import com.smartrecruit.user.service.CandidatePhotoService;
import lombok.RequiredArgsConstructor;
import org.springframework.http.CacheControl;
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

/** Photo of a candidate (BE-USER-09), read by the same people as the profile. */
@RestController
@RequestMapping("/api/v1/users/candidates")
@RequiredArgsConstructor
public class CandidatePhotoController {

    private final CandidatePhotoService photoService;
    private final AnonymousHiringGuard anonymousHiring;

    /** JPG or PNG of 2 MB at most in the part {@code file}; answers the profile with its new {@code photoUrl}. */
    @PutMapping(path = "/me/photo", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    @PreAuthorize("hasRole('CANDIDATE')")
    public CandidateProfileResponse save(@AuthenticationPrincipal AuthenticatedUser user,
                                         @RequestParam(name = "file", required = false) MultipartFile file) {
        return photoService.save(user.id(), file);
    }

    @DeleteMapping("/me/photo")
    @PreAuthorize("hasRole('CANDIDATE')")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void delete(@AuthenticationPrincipal AuthenticatedUser user) {
        photoService.delete(user.id());
    }

    /** Target of {@code photoUrl}, whose {@code v} changes with the photo. */
    @GetMapping("/{candidateId}/photo")
    @PreAuthorize("hasAnyRole('RECRUITER', 'ADMIN') or (hasRole('CANDIDATE') and #candidateId == principal.id())")
    public ResponseEntity<byte[]> photo(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID candidateId) {
        anonymousHiring.requireVisible(user, candidateId);
        return ResponseEntity.ok()
                .contentType(MediaType.IMAGE_JPEG)
                // Short: an erased account's photo must not stay in browsers.
                .cacheControl(CacheControl.maxAge(Duration.ofMinutes(5)).cachePrivate())
                .header("X-Content-Type-Options", "nosniff")
                .body(photoService.get(candidateId));
    }
}
