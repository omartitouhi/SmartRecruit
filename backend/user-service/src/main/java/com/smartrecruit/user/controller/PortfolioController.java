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
import org.springframework.util.StringUtils;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.util.HtmlUtils;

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

    /**
     * FE-USER-05: what a social network reads when the page is shared. It does not run JavaScript, so nginx sends it here
     * instead of the application (frontend/nginx.conf). 404 like {@link #publicPage}.
     */
    @GetMapping(value = "/portfolios/{slug}/preview", produces = "text/html;charset=UTF-8")
    public String preview(@PathVariable String slug) {
        PublicPortfolioResponse page = portfolios.publicPage(slug);
        String title = HtmlUtils.htmlEscape(page.firstName() + " " + page.lastName(), "UTF-8");
        String about = StringUtils.hasText(page.headline()) ? page.headline() : "Portfolio sur SmartRecruit";
        String description = HtmlUtils.htmlEscape(about, "UTF-8");
        return """
                <!doctype html>
                <html lang="fr">
                <head>
                <meta charset="UTF-8">
                <title>%1$s</title>
                <meta name="description" content="%2$s">
                <meta property="og:type" content="profile">
                <meta property="og:site_name" content="SmartRecruit">
                <meta property="og:title" content="%1$s">
                <meta property="og:description" content="%2$s">
                <meta name="twitter:card" content="summary">
                </head>
                <body><h1>%1$s</h1><p>%2$s</p></body>
                </html>
                """.formatted(title, description);
    }

    @GetMapping("/candidates/me/resume.pdf")
    @PreAuthorize("hasRole('CANDIDATE')")
    public ResponseEntity<byte[]> resume(@AuthenticationPrincipal AuthenticatedUser user,
                                         @RequestParam(defaultValue = "classique") String template) {
        return pdf(resumes.generate(user.id(), template));
    }

    /** BE-USER-16: the same CV, presented for one offer. Nothing is saved. */
    @PostMapping("/candidates/me/resume.pdf")
    @PreAuthorize("hasRole('CANDIDATE')")
    public ResponseEntity<byte[]> adaptedResume(@AuthenticationPrincipal AuthenticatedUser user,
                                                @Valid @RequestBody ResumePdfService.Adaptation adaptation) {
        return pdf(resumes.generate(user.id(), adaptation));
    }

    private static ResponseEntity<byte[]> pdf(byte[] content) {
        return ResponseEntity.ok().contentType(MediaType.APPLICATION_PDF).cacheControl(CacheControl.noStore())
                .header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"cv-smartrecruit.pdf\"").body(content);
    }
}
