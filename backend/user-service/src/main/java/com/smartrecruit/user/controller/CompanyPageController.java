package com.smartrecruit.user.controller;

import com.smartrecruit.user.dto.CompanyPhotoResponse;
import com.smartrecruit.user.dto.CompanySiteRequest;
import com.smartrecruit.user.dto.CompanySiteResponse;
import com.smartrecruit.user.dto.PhotoOrderRequest;
import com.smartrecruit.user.model.CompanyPhoto;
import com.smartrecruit.user.security.AuthenticatedUser;
import com.smartrecruit.user.service.CompanyPhotoService;
import com.smartrecruit.user.service.CompanySiteService;
import jakarta.validation.Valid;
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
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

import java.time.Duration;
import java.util.List;
import java.util.UUID;

/** Sites (BE-COMP-13) and photos (BE-COMP-15) of a company, changed by its members only. */
@RestController
@RequestMapping("/api/v1/users/companies/{id}")
@RequiredArgsConstructor
public class CompanyPageController {

    private final CompanySiteService siteService;
    private final CompanyPhotoService photoService;

    @PostMapping("/sites")
    @PreAuthorize("hasRole('RECRUITER')")
    @ResponseStatus(HttpStatus.CREATED)
    public CompanySiteResponse addSite(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id,
                                       @Valid @RequestBody CompanySiteRequest request) {
        return siteService.add(user.id(), id, request);
    }

    @PutMapping("/sites/{siteId}")
    @PreAuthorize("hasRole('RECRUITER')")
    public CompanySiteResponse updateSite(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id,
                                          @PathVariable UUID siteId, @Valid @RequestBody CompanySiteRequest request) {
        return siteService.update(user.id(), id, siteId, request);
    }

    /** 409 while a published offer refers to the site. */
    @DeleteMapping("/sites/{siteId}")
    @PreAuthorize("hasRole('RECRUITER')")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void deleteSite(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id,
                           @PathVariable UUID siteId) {
        siteService.delete(user.id(), id, siteId);
    }

    /** PNG, JPEG or WebP of 2 MB at most in the part {@code file}; answers every photo in order. */
    @PostMapping(path = "/photos", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    @PreAuthorize("hasRole('RECRUITER')")
    @ResponseStatus(HttpStatus.CREATED)
    public List<CompanyPhotoResponse> addPhoto(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id,
                                               @RequestParam(name = "file", required = false) MultipartFile file) {
        return photoService.add(user.id(), id, file);
    }

    @PutMapping("/photos/order")
    @PreAuthorize("hasRole('RECRUITER')")
    public List<CompanyPhotoResponse> reorderPhotos(@AuthenticationPrincipal AuthenticatedUser user,
                                                    @PathVariable UUID id, @Valid @RequestBody PhotoOrderRequest request) {
        return photoService.reorder(user.id(), id, request.photoIds());
    }

    @DeleteMapping("/photos/{photoId}")
    @PreAuthorize("hasRole('RECRUITER')")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void deletePhoto(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id,
                            @PathVariable UUID photoId) {
        photoService.delete(user.id(), id, photoId);
    }

    /** Public like the company page; a photo never changes, so browsers may keep it. */
    @GetMapping("/photos/{photoId}")
    public ResponseEntity<byte[]> photo(@PathVariable UUID id, @PathVariable UUID photoId) {
        CompanyPhoto photo = photoService.get(id, photoId);
        return ResponseEntity.ok()
                .contentType(MediaType.parseMediaType(photo.getContentType()))
                .cacheControl(CacheControl.maxAge(Duration.ofDays(30)).cachePublic().immutable())
                .header("X-Content-Type-Options", "nosniff")
                .body(photo.getContent());
    }
}
