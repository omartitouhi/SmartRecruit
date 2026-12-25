package com.smartrecruit.application.offer;

import com.smartrecruit.application.exception.ApiException;
import com.smartrecruit.application.offer.OfferDtos.ChecklistRequest;
import com.smartrecruit.application.offer.OfferDtos.DocumentReviewRequest;
import com.smartrecruit.application.offer.OfferDtos.DoneRequest;
import com.smartrecruit.application.offer.OfferDtos.ItemRequest;
import com.smartrecruit.application.offer.OfferDtos.ItemResponse;
import com.smartrecruit.application.offer.OfferDtos.OnboardingResponse;
import com.smartrecruit.application.security.AuthenticatedUser;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.util.List;
import java.util.UUID;

/** Arrival of the candidates who signed (BE-OFFER-04). */
@RestController
@RequestMapping("/api/v1/applications")
@RequiredArgsConstructor
public class OnboardingController {

    private final OnboardingService onboardings;
    private final OfferTemplateService templates;

    @GetMapping("/onboarding-template")
    @PreAuthorize("hasRole('RECRUITER')")
    public List<OnboardingTemplate.Item> checklist(@AuthenticationPrincipal AuthenticatedUser user) {
        return templates.checklist(user.id());
    }

    @PutMapping("/onboarding-template")
    @PreAuthorize("hasRole('RECRUITER')")
    public List<OnboardingTemplate.Item> saveChecklist(@AuthenticationPrincipal AuthenticatedUser user,
                                                       @Valid @RequestBody ChecklistRequest request) {
        return templates.saveChecklist(user.id(), request.items());
    }

    @GetMapping("/onboardings")
    @PreAuthorize("hasRole('RECRUITER')")
    public List<OnboardingResponse> ofCompany(@AuthenticationPrincipal AuthenticatedUser user,
                                              @RequestParam(required = false) UUID applicationId) {
        return onboardings.ofCompany(user.id(), applicationId);
    }

    @GetMapping("/onboardings/me")
    @PreAuthorize("hasRole('CANDIDATE')")
    public List<OnboardingResponse> mine(@AuthenticationPrincipal AuthenticatedUser user) {
        return onboardings.mine(user.id());
    }

    @PostMapping("/onboardings/{id}/items")
    @ResponseStatus(HttpStatus.CREATED)
    @PreAuthorize("hasRole('RECRUITER')")
    public ItemResponse add(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id, @Valid @RequestBody ItemRequest request) {
        return onboardings.add(user.id(), id, request);
    }

    @DeleteMapping("/onboarding-items/{itemId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @PreAuthorize("hasRole('RECRUITER')")
    public void remove(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID itemId) {
        onboardings.remove(user.id(), itemId);
    }

    @PatchMapping("/onboarding-items/{itemId}")
    @PreAuthorize("hasAnyRole('CANDIDATE', 'RECRUITER')")
    public ItemResponse complete(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID itemId,
                                 @Valid @RequestBody DoneRequest request) {
        return onboardings.complete(user, itemId, request.done());
    }

    @PostMapping("/onboarding-items/{itemId}/review")
    @PreAuthorize("hasRole('RECRUITER')")
    public ItemResponse review(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID itemId,
                               @Valid @RequestBody DocumentReviewRequest request) {
        return onboardings.review(user.id(), itemId, request.accepted(), request.comment());
    }

    @PostMapping(path = "/onboarding-items/{itemId}/file", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    @PreAuthorize("hasRole('CANDIDATE')")
    public ItemResponse upload(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID itemId,
                               @RequestParam(name = "file", required = false) MultipartFile file) throws IOException {
        if (file == null || file.isEmpty()) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "Envoyez le document dans le champ 'file'");
        }
        return onboardings.upload(user.id(), itemId, file.getOriginalFilename(), file.getBytes());
    }

    @GetMapping("/onboarding-items/{itemId}/file")
    @PreAuthorize("hasAnyRole('CANDIDATE', 'RECRUITER')")
    public ResponseEntity<byte[]> download(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID itemId) {
        OnboardingService.Download found = onboardings.download(user, itemId);
        return OfferLetterController.file(found.name(), found.file().contentType(), found.file().content());
    }
}
