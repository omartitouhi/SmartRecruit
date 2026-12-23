package com.smartrecruit.dashboard.controller;

import com.smartrecruit.dashboard.dto.PageResponse;
import com.smartrecruit.dashboard.dto.SupportDtos.Article;
import com.smartrecruit.dashboard.dto.SupportDtos.ArticleRequest;
import com.smartrecruit.dashboard.dto.SupportDtos.Handling;
import com.smartrecruit.dashboard.dto.SupportDtos.NewRequest;
import com.smartrecruit.dashboard.dto.SupportDtos.Request;
import com.smartrecruit.dashboard.dto.SupportDtos.Status;
import com.smartrecruit.dashboard.security.AuthenticatedUser;
import com.smartrecruit.dashboard.service.SupportService;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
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

import java.util.List;
import java.util.UUID;

/** BE-SUP-01: help centre of every signed-in user, managed by the admins. */
@RestController
@RequestMapping("/api/v1/support")
@RequiredArgsConstructor
public class SupportController {

    private final SupportService support;

    @GetMapping("/faq")
    @PreAuthorize("hasAnyRole('CANDIDATE', 'RECRUITER', 'ADMIN')")
    public List<Article> faq(@RequestParam(required = false) String q) {
        return support.faq(q);
    }

    @PostMapping("/faq")
    @PreAuthorize("hasRole('ADMIN')")
    @ResponseStatus(HttpStatus.CREATED)
    public Article create(@Valid @RequestBody ArticleRequest article) {
        return support.saveArticle(null, article);
    }

    @PutMapping("/faq/{id}")
    @PreAuthorize("hasRole('ADMIN')")
    public Article update(@PathVariable UUID id, @Valid @RequestBody ArticleRequest article) {
        return support.saveArticle(id, article);
    }

    @DeleteMapping("/faq/{id}")
    @PreAuthorize("hasRole('ADMIN')")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void delete(@PathVariable UUID id) {
        support.deleteArticle(id);
    }

    @PostMapping("/requests")
    @PreAuthorize("hasAnyRole('CANDIDATE', 'RECRUITER')")
    @ResponseStatus(HttpStatus.CREATED)
    public Request send(@AuthenticationPrincipal AuthenticatedUser user, @Valid @RequestBody NewRequest request) {
        return support.send(user, request);
    }

    @GetMapping("/requests/me")
    @PreAuthorize("hasAnyRole('CANDIDATE', 'RECRUITER')")
    public List<Request> mine(@AuthenticationPrincipal AuthenticatedUser user) {
        return support.ofAuthor(user.id());
    }

    @GetMapping("/requests")
    @PreAuthorize("hasRole('ADMIN')")
    public PageResponse<Request> list(@RequestParam(required = false) Status status, @RequestParam(defaultValue = "0") int page,
                                      @RequestParam(defaultValue = "20") int size) {
        return support.list(status, page, size);
    }

    @PatchMapping("/requests/{id}")
    @PreAuthorize("hasRole('ADMIN')")
    public Request handle(@AuthenticationPrincipal AuthenticatedUser admin, @PathVariable UUID id, @Valid @RequestBody Handling handling) {
        return support.handle(admin.id(), id, handling);
    }
}
