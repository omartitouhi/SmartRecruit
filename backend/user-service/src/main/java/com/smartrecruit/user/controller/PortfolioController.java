package com.smartrecruit.user.controller;

import com.smartrecruit.user.dto.PortfolioDto;
import com.smartrecruit.user.dto.PublicPortfolioResponse;
import com.smartrecruit.user.security.AuthenticatedUser;
import com.smartrecruit.user.service.PortfolioService;
import com.smartrecruit.user.service.ResumePdfService;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** Portfolio (BE-USER-07) and CV generated from the profile (BE-USER-08). */
@RestController
@RequestMapping("/api/v1/users")
@RequiredArgsConstructor
public class PortfolioController {

    private final PortfolioService portfolios;
    private final ResumePdfService resumes;

    @GetMapping("/candidates/me/portfolio")
    @PreAuthorize("hasRole('CANDIDATE')")
    public PortfolioDto mine(@AuthenticationPrincipal AuthenticatedUser user) {
        return portfolios.get(user.id());
    }

    @PutMapping("/candidates/me/portfolio")
    @PreAuthorize("hasRole('CANDIDATE')")
    public PortfolioDto save(@AuthenticationPrincipal AuthenticatedUser user, @Valid @RequestBody PortfolioDto portfolio) {
        return portfolios.save(user.id(), portfolio);
    }

    /** Open to visitors, see SecurityConfig. */
    @GetMapping("/portfolios/{slug}")
    public PublicPortfolioResponse publicPage(@PathVariable String slug) {
        return portfolios.publicPage(slug);
    }

    @GetMapping("/candidates/me/resume.pdf")
    @PreAuthorize("hasRole('CANDIDATE')")
    public ResponseEntity<byte[]> resume(@AuthenticationPrincipal AuthenticatedUser user,
                                         @RequestParam(defaultValue = "classique") String template) {
        return ResponseEntity.ok().contentType(MediaType.APPLICATION_PDF).cacheControl(CacheControl.noStore())
                .header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"cv-smartrecruit.pdf\"")
                .body(resumes.generate(user.id(), template));
    }
}
