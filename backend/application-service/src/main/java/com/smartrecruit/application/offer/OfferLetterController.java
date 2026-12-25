package com.smartrecruit.application.offer;

import com.smartrecruit.application.offer.OfferDtos.ApprovalRequest;
import com.smartrecruit.application.offer.OfferDtos.CreateRequest;
import com.smartrecruit.application.offer.OfferDtos.LetterRequest;
import com.smartrecruit.application.offer.OfferDtos.MessageRequest;
import com.smartrecruit.application.offer.OfferDtos.MyLetter;
import com.smartrecruit.application.offer.OfferDtos.NegotiationRequest;
import com.smartrecruit.application.offer.OfferDtos.RefusalRequest;
import com.smartrecruit.application.offer.OfferDtos.RevisionRequest;
import com.smartrecruit.application.offer.OfferDtos.SignatureRequest;
import com.smartrecruit.application.offer.OfferDtos.TeamLetter;
import com.smartrecruit.application.offer.OfferDtos.TemplateRequest;
import com.smartrecruit.application.offer.OfferDtos.TemplateResponse;
import com.smartrecruit.application.security.AuthenticatedUser;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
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

import java.util.List;
import java.util.UUID;

/** Offer letters and their templates (BE-OFFER-01 to 03). */
@RestController
@RequestMapping("/api/v1/applications")
@RequiredArgsConstructor
public class OfferLetterController {

    private final OfferLetterService letters;
    private final OfferTemplateService templates;

    @GetMapping("/offer-templates")
    @PreAuthorize("hasRole('RECRUITER')")
    public List<TemplateResponse> templates(@AuthenticationPrincipal AuthenticatedUser user) {
        return templates.list(user.id()).stream().map(TemplateResponse::from).toList();
    }

    @PostMapping("/offer-templates")
    @ResponseStatus(HttpStatus.CREATED)
    @PreAuthorize("hasRole('RECRUITER')")
    public TemplateResponse createTemplate(@AuthenticationPrincipal AuthenticatedUser user, @Valid @RequestBody TemplateRequest request) {
        return TemplateResponse.from(templates.create(user.id(), request));
    }

    @PutMapping("/offer-templates/{id}")
    @PreAuthorize("hasRole('RECRUITER')")
    public TemplateResponse updateTemplate(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id,
                                           @Valid @RequestBody TemplateRequest request) {
        return TemplateResponse.from(templates.update(user.id(), id, request));
    }

    @DeleteMapping("/offer-templates/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @PreAuthorize("hasRole('RECRUITER')")
    public void deleteTemplate(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id) {
        templates.delete(user.id(), id);
    }

    @GetMapping("/offer-letters")
    @PreAuthorize("hasRole('RECRUITER')")
    public List<TeamLetter> ofCompany(@AuthenticationPrincipal AuthenticatedUser user, @RequestParam(required = false) UUID applicationId) {
        return letters.ofCompany(user.id(), applicationId);
    }

    @PostMapping("/offer-letters")
    @ResponseStatus(HttpStatus.CREATED)
    @PreAuthorize("hasRole('RECRUITER')")
    public TeamLetter create(@AuthenticationPrincipal AuthenticatedUser user, @Valid @RequestBody CreateRequest request) {
        return letters.create(user.id(), request);
    }

    @PutMapping("/offer-letters/{id}")
    @PreAuthorize("hasRole('RECRUITER')")
    public TeamLetter edit(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id, @Valid @RequestBody LetterRequest request) {
        return letters.edit(user.id(), id, request);
    }

    @DeleteMapping("/offer-letters/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @PreAuthorize("hasRole('RECRUITER')")
    public void delete(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id) {
        letters.delete(user.id(), id);
    }

    @PostMapping("/offer-letters/{id}/submission")
    @PreAuthorize("hasRole('RECRUITER')")
    public TeamLetter submit(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id, @Valid @RequestBody RevisionRequest request) {
        return letters.submit(user.id(), id, request.revision());
    }

    @PostMapping("/offer-letters/{id}/approval")
    @PreAuthorize("hasRole('RECRUITER')")
    public TeamLetter approve(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id, @Valid @RequestBody ApprovalRequest request) {
        return letters.approve(user.id(), id, request);
    }

    @PostMapping("/offer-letters/{id}/reply")
    @PreAuthorize("hasRole('RECRUITER')")
    public TeamLetter maintain(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id, @Valid @RequestBody MessageRequest request) {
        return letters.maintain(user.id(), id, request.message());
    }

    @PostMapping("/offer-letters/{id}/withdrawal")
    @PreAuthorize("hasRole('RECRUITER')")
    public TeamLetter withdraw(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id, @Valid @RequestBody MessageRequest request) {
        return letters.withdraw(user.id(), id, request.message());
    }

    @GetMapping("/offer-letters/me")
    @PreAuthorize("hasRole('CANDIDATE')")
    public List<MyLetter> mine(@AuthenticationPrincipal AuthenticatedUser user) {
        return letters.mine(user.id());
    }

    @PostMapping("/offer-letters/{id}/acceptance")
    @PreAuthorize("hasRole('CANDIDATE')")
    public MyLetter accept(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id, @Valid @RequestBody RevisionRequest request) {
        return letters.accept(user.id(), id, request.revision());
    }

    @PostMapping("/offer-letters/{id}/refusal")
    @PreAuthorize("hasRole('CANDIDATE')")
    public MyLetter decline(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id, @Valid @RequestBody RefusalRequest request) {
        return letters.decline(user.id(), id, request.message());
    }

    @PostMapping("/offer-letters/{id}/negotiation")
    @PreAuthorize("hasRole('CANDIDATE')")
    public MyLetter negotiate(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id, @Valid @RequestBody NegotiationRequest request) {
        return letters.negotiate(user.id(), id, request);
    }

    @PostMapping("/offer-letters/{id}/signature")
    @PreAuthorize("hasRole('CANDIDATE')")
    public MyLetter sign(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id, @Valid @RequestBody SignatureRequest request) {
        return letters.sign(user.id(), id, request);
    }

    @GetMapping("/offer-letters/{id}/pdf")
    @PreAuthorize("hasAnyRole('CANDIDATE', 'RECRUITER')")
    public ResponseEntity<byte[]> pdf(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id) {
        return file("proposition-" + id + ".pdf", "application/pdf", letters.pdf(user, id));
    }

    static ResponseEntity<byte[]> file(String name, String contentType, byte[] content) {
        return ResponseEntity.ok().contentType(MediaType.parseMediaType(contentType))
                .header(HttpHeaders.CONTENT_DISPOSITION,
                        ContentDisposition.attachment().filename(name, java.nio.charset.StandardCharsets.UTF_8).build().toString())
                .header("X-Content-Type-Options", "nosniff")
                .body(content);
    }
}
