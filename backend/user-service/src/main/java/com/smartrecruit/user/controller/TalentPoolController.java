package com.smartrecruit.user.controller;

import com.smartrecruit.user.dto.TalentPoolDtos.EntryRequest;
import com.smartrecruit.user.dto.TalentPoolDtos.ListRequest;
import com.smartrecruit.user.dto.TalentPoolDtos.TalentListResponse;
import com.smartrecruit.user.dto.TalentPoolDtos.TalentResponse;
import com.smartrecruit.user.security.AuthenticatedUser;
import com.smartrecruit.user.service.TalentPoolService;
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
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.UUID;

/** Talent pool of the recruiter's company (BE-COMP-07). */
@RestController
@RequestMapping("/api/v1/users/talent-lists")
@PreAuthorize("hasRole('RECRUITER')")
@RequiredArgsConstructor
public class TalentPoolController {

    private final TalentPoolService pool;

    @GetMapping
    public List<TalentListResponse> lists(@AuthenticationPrincipal AuthenticatedUser user) {
        return pool.lists(user);
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public TalentListResponse create(@AuthenticationPrincipal AuthenticatedUser user, @Valid @RequestBody ListRequest request) {
        return pool.create(user, request.name());
    }

    @PatchMapping("/{listId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void rename(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID listId,
                       @Valid @RequestBody ListRequest request) {
        pool.rename(user, listId, request.name());
    }

    @DeleteMapping("/{listId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void delete(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID listId) {
        pool.delete(user, listId);
    }

    @GetMapping("/{listId}/candidates")
    public List<TalentResponse> candidates(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID listId) {
        return pool.candidates(user, listId);
    }

    @PutMapping("/{listId}/candidates/{candidateId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void put(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID listId, @PathVariable UUID candidateId,
                    @Valid @RequestBody EntryRequest request) {
        pool.put(user, listId, candidateId, request.tags());
    }

    @DeleteMapping("/{listId}/candidates/{candidateId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void remove(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID listId, @PathVariable UUID candidateId) {
        pool.remove(user, listId, candidateId);
    }
}
